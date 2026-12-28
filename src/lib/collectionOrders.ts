import { invalidateCache } from './cache';
import { refreshPublicCollectionsCache } from './quizCollections';
import { PUBLIC_CACHE_URL, SUPABASE_URL, supabase } from './supabase';
import { cfOrders, isCfPrimaryActive } from './cfDataApi';
import type {
  AdminCollectionOrderRow,
  CollectionOrder,
  QuizCollection,
} from '../types/database';

const ORDER_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Generates a short reconciliation code formatted as `MUA-XXXX`. */
export function generateCollectionOrderCode(): string {
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += ORDER_CODE_CHARS[Math.floor(Math.random() * ORDER_CODE_CHARS.length)];
  }
  return `MUA-${suffix}`;
}

/** Bank-transfer safe addInfo text (spaces instead of hyphens). */
export function formatCollectionTransferNote(orderCode: string): string {
  return orderCode.replace(/-/g, ' ').trim();
}

export const PAID_COLLECTION_COUNTS_CACHE_KEY = 'collections:paid-unlock-counts';
export const PAID_COLLECTION_COUNTS_CACHE_TTL_MS = 10 * 60 * 1000;

const COLLECTION_ORDER_SELECT =
  'id, collection_id, user_id, order_code, amount_vnd, status, buyer_confirmed_at, activated_at, created_at';

export async function fetchPaidCollectionUnlockCounts(): Promise<Record<string, number>> {
  let rows: Array<{ collection_id?: string; owner_count?: number | string }> | null = null;

  if (PUBLIC_CACHE_URL && PUBLIC_CACHE_URL !== SUPABASE_URL) {
    try {
      const res = await fetch(`${PUBLIC_CACHE_URL}/paid-collection-counts`, {
        method: 'GET',
      });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json)) rows = json;
      }
    } catch {
      // Fallback to direct Supabase RPC below
    }
  }

  if (!rows) {
    const { data, error } = await supabase.rpc('get_paid_collection_unlock_counts');
    if (error || !Array.isArray(data)) return {};
    rows = data as Array<{ collection_id?: string; owner_count?: number | string }>;
  }

  const map: Record<string, number> = {};
  for (const row of rows) {
    if (row?.collection_id) {
      map[String(row.collection_id)] = Math.max(0, Number(row.owner_count ?? 0));
    }
  }
  return map;
}

export function getUserCollectionUnlocksCacheKey(userId?: string | null): string {
  return userId ? `collections:unlocks:${userId}` : 'collections:unlocks:guest';
}

export async function fetchMyUnlockedCollectionIdList(
  userId?: string | null,
): Promise<string[]> {
  if (!userId) return [];
  if (isCfPrimaryActive()) {
    return await cfOrders.getMyUnlocks().catch(() => []);
  }
  const { data, error } = await supabase
    .from('collection_unlocks')
    .select('collection_id')
    .eq('user_id', userId);
  if (error || !Array.isArray(data)) return [];
  return data.map((r) => String(r.collection_id));
}

export async function fetchMyUnlockedCollectionIds(
  userId?: string | null,
): Promise<Set<string>> {
  return new Set(await fetchMyUnlockedCollectionIdList(userId));
}

/**
 * Reuses an active `pending` order for the same (user, collection, price) if present,
 * otherwise creates a new `MUA-XXXX` order.
 */
export async function createOrReuseCollectionOrder(
  userId: string,
  collection: Pick<QuizCollection, 'id' | 'price_vnd'>,
): Promise<CollectionOrder> {
  if (isCfPrimaryActive()) {
    try {
      return await cfOrders.createOrReuse(collection.id);
    } catch (err) {
      if (err instanceof Error && err.message.includes('miễn phí')) {
        void refreshPublicCollectionsCache();
      }
      throw err;
    }
  }

  const { data: freshCol, error: freshColErr } = await supabase
    .from('quiz_collections')
    .select('price_vnd')
    .eq('id', collection.id)
    .single();

  if (freshColErr || !freshCol) {
    throw new Error('Không thể kiểm tra giá mới nhất của tuyển tập lúc này.');
  }

  const freshPriceVnd = Math.max(0, Math.round(Number(freshCol.price_vnd ?? 0)));
  if (freshPriceVnd <= 0) {
    void refreshPublicCollectionsCache();
    throw new Error(
      'Tuyển tập này vừa được chuyển sang miễn phí. Vui lòng tải lại để làm bài ngay!',
    );
  }

  const { data: existingList } = await supabase
    .from('collection_orders')
    .select(COLLECTION_ORDER_SELECT)
    .eq('user_id', userId)
    .eq('collection_id', collection.id)
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
    .limit(1);

  const existing = (existingList?.[0] as CollectionOrder | undefined) ?? null;
  if (existing && Number(existing.amount_vnd) === freshPriceVnd) {
    return existing;
  }

  for (let attempt = 0; attempt < 5; attempt++) {
    const orderCode = generateCollectionOrderCode();
    const { data, error } = await supabase
      .from('collection_orders')
      .insert({
        collection_id: collection.id,
        user_id: userId,
        order_code: orderCode,
        amount_vnd: freshPriceVnd,
        status: 'pending',
      })
      .select(COLLECTION_ORDER_SELECT)
      .single();

    if (!error && data) {
      return data as CollectionOrder;
    }
    if (error?.code === '23505') continue;
    throw new Error(error?.message || 'Không thể tạo đơn thanh toán lúc này.');
  }

  throw new Error('Không thể tạo mã đơn duy nhất. Vui lòng thử lại.');
}

/**
 * Marks buyer transfer confirmation timestamp on a pending order;
 * the Postgres trigger notifies Admins via the notification bell.
 */
export async function confirmBuyerCollectionTransfer(
  orderId: string,
  userId: string,
): Promise<CollectionOrder> {
  if (isCfPrimaryActive()) {
    return await cfOrders.buyerConfirm(orderId);
  }
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('collection_orders')
    .update({ buyer_confirmed_at: nowIso })
    .eq('id', orderId)
    .eq('user_id', userId)
    .eq('status', 'pending')
    .select(COLLECTION_ORDER_SELECT)
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Không thể xác nhận chuyển khoản lúc này.');
  }
  return data as CollectionOrder;
}

export async function fetchAdminCollectionOrders(): Promise<AdminCollectionOrderRow[]> {
  if (isCfPrimaryActive()) {
    return await cfOrders.adminListOrders();
  }
  const { data, error } = await supabase.rpc('admin_list_collection_orders');
  if (error) throw new Error(error.message);
  return (data as AdminCollectionOrderRow[]) ?? [];
}

export interface AdminUnlockRecord {
  collection_id: string;
  collection_title: string;
  user_id: string;
  buyer_name: string;
  buyer_email: string;
  order_id: string | null;
  unlocked_at: string;
}

export async function fetchAdminCollectionUnlocks(): Promise<AdminUnlockRecord[]> {
  if (isCfPrimaryActive()) {
    return await cfOrders.adminListUnlocks();
  }
  const { data, error } = await supabase.rpc('admin_list_collection_unlocks');
  if (error) throw new Error(error.message);
  return (data as AdminUnlockRecord[]) ?? [];
}

export async function activateCollectionOrderByAdmin(
  order: Pick<CollectionOrder, 'id' | 'collection_id' | 'user_id'>,
  adminUserId: string,
): Promise<void> {
  if (isCfPrimaryActive()) {
    await cfOrders.adminActivate(order.id);
    invalidateCache('collections:');
    return;
  }
  const nowIso = new Date().toISOString();
  const { error: orderErr } = await supabase
    .from('collection_orders')
    .update({
      status: 'paid',
      activated_by: adminUserId,
      activated_at: nowIso,
    })
    .eq('id', order.id)
    .eq('status', 'pending');

  if (orderErr) throw new Error(orderErr.message);

  const { error: unlockErr } = await supabase.from('collection_unlocks').upsert(
    {
      collection_id: order.collection_id,
      user_id: order.user_id,
      order_id: order.id,
      unlocked_at: nowIso,
    },
    { onConflict: 'collection_id,user_id' },
  );

  if (unlockErr) throw new Error(unlockErr.message);
  invalidateCache('collections:');
}

export async function cancelCollectionOrderByAdmin(orderId: string): Promise<void> {
  if (isCfPrimaryActive()) {
    await cfOrders.adminCancel(orderId);
    return;
  }
  const { error } = await supabase
    .from('collection_orders')
    .update({ status: 'cancelled' })
    .eq('id', orderId)
    .eq('status', 'pending');
  if (error) throw new Error(error.message);
}

export async function restoreCancelledCollectionOrder(orderId: string): Promise<void> {
  if (isCfPrimaryActive()) {
    await cfOrders.adminRestore(orderId);
    return;
  }
  const { error } = await supabase
    .from('collection_orders')
    .update({ status: 'pending' })
    .eq('id', orderId)
    .eq('status', 'cancelled');
  if (error) throw new Error(error.message);
}

export async function grantCollectionUnlockByEmail(
  email: string,
  collectionId: string,
): Promise<{
  ok: boolean;
  user_id: string;
  buyer_email: string;
  buyer_name: string;
  already_unlocked: boolean;
}> {
  if (isCfPrimaryActive()) {
    const res = await cfOrders.adminGrantUnlock(email.trim(), collectionId);
    invalidateCache('collections:');
    return res;
  }
  const { data, error } = await supabase.rpc('admin_grant_collection_unlock', {
    p_email: email.trim(),
    p_collection_id: collectionId,
  });
  if (error) throw new Error(error.message);
  invalidateCache('collections:');
  return data as {
    ok: boolean;
    user_id: string;
    buyer_email: string;
    buyer_name: string;
    already_unlocked: boolean;
  };
}
