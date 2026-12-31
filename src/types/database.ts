export type Visibility = 'public' | 'unlisted' | 'private';
export type Difficulty = 'easy' | 'medium' | 'hard';
export type QuizLanguage = 'vi' | 'en';
export type QuizPurpose = 'learn_new' | 'exam';
export type GradeLevel = '10' | '11' | '12' | 'thptqg';
export type QuizMode = 'exam' | 'study' | 'mistakes';
export type SourceType = 'ai' | 'prompt' | 'manual' | 'official';
export type QuestionType =
  | 'mcq'
  | 'true_false'
  | 'short_answer'
  | 'multi_select'
  | 'dropdown_match'
  | 'writing';
export interface DropdownMatchItem {
  label: string;
  choices: string[];
  answer: string;
}
export type QuizFormat =
  | 'mcq_only'
  | 'true_false_only'
  | 'short_answer_only'
  | 'mixed_gdpt_2025';
export type TrueFalseBooleanTuple = boolean[];
export type TrueFalseSelectionTuple = (boolean | null)[];

export interface SocialLinks {
  facebook?: string;
  instagram?: string;
  tiktok?: string;
  threads?: string;
  github?: string;
  website?: string;
}

export interface Profile {
  id: string;
  full_name: string;
  student_class: string;
  faculty?: string;
  school: string;
  bio: string;
  avatar_url: string;
  equipped_badge_id?: string | null;
  weekly_goal?: number | null;
  streak_freeze_dates?: string[] | null;
  study_note_code?: number | null;
  last_seen_at?: string | null;
  show_active_status?: boolean;
  social_links?: SocialLinks | null;
  created_at: string;
}

export type FriendMessageReaction = string;

export interface FriendMessage {
  id: string;
  sender_id: string;
  recipient_id: string;
  msg_code: number | null;
  custom_text?: string | null;
  quiz_id: string | null;
  reply_to_id?: string | null;
  reaction: FriendMessageReaction | null;
  is_read: boolean;
  created_at: string;
  edited_at?: string | null;
  recalled_at?: string | null;
}

export interface Course {
  id: string;
  code: string;
  name: string;
  category: string;
  description: string;
  icon: string;
  color: string;
  is_official: boolean;
  school?: string | null;
  created_by: string | null;
  created_at: string;
}

export interface VideoStudyNoteMeta {
  youtubeId: string;
  url?: string;
  channel?: string;
}

export interface StudyNote {
  id: string;
  course_id: string;
  title: string;
  summary: string;
  content: string;
  author_id: string | null;
  is_official: boolean;
  language?: QuizLanguage;
  grade_level?: GradeLevel | null;
  is_video?: boolean;
  video_meta?: VideoStudyNoteMeta | null;
  created_at: string;
  updated_at: string;
  course?: Course;
  author?: Profile;
}

export interface Quiz {
  id: string;
  course_id: string | null;
  title: string;
  description: string;
  author_id: string | null;
  visibility: Visibility;
  share_code: string;
  time_limit_minutes: number;
  shuffle_questions: boolean;
  shuffle_options: boolean;
  source_type: SourceType;
  difficulty?: Difficulty;
  language?: QuizLanguage;
  purpose?: QuizPurpose;
  grade_level?: GradeLevel | null;
  is_official: boolean;
  is_archived?: boolean;
  is_author_featured?: boolean;
  created_at: string;
  updated_at: string;
  course?: Course | null;
  author?: Profile | null;
  question_count?: number;
  attempt_count?: number;
  rating_avg?: number;
  rating_count?: number;
  open_reports_count?: number;
}

export type CollectionVisibility = 'public' | 'private';

export interface QuizCollectionItem {
  collection_id: string;
  quiz_id: string;
  sort_order: number;
  added_at: string;
  quiz?: Quiz | null;
}

export interface QuizCollection {
  id: string;
  title: string;
  description: string;
  course_id: string | null;
  author_id: string;
  visibility: CollectionVisibility;
  is_official: boolean;
  price_vnd?: number;
  preview_quiz_count?: number;
  created_at: string;
  updated_at: string;
  course?: Course | null;
  author?: Profile | null;
  items?: QuizCollectionItem[];
}

export type CollectionOrderStatus = 'pending' | 'paid' | 'cancelled';

export interface CollectionOrder {
  id: string;
  collection_id: string;
  user_id: string;
  order_code: string;
  amount_vnd: number;
  status: CollectionOrderStatus;
  buyer_confirmed_at: string | null;
  activated_by?: string | null;
  activated_at: string | null;
  created_at: string;
}

export interface AdminCollectionOrderRow extends CollectionOrder {
  collection_title: string;
  collection_price_vnd: number;
  buyer_name: string;
  buyer_email: string;
  buyer_class: string;
  buyer_avatar_url: string;
}

export interface CollectionUnlock {
  collection_id: string;
  user_id: string;
  order_id: string | null;
  unlocked_at: string;
}

export interface Question {
  id: string;
  quiz_id: string;
  question_type?: QuestionType;
  passage?: string;
  content: string;
  options: string[];
  option_images?: (string | null)[] | null;
  option_image_prompts?: string[] | null;
  correct_index: number;
  correct_indices?: number[] | null;
  tf_answers?: TrueFalseBooleanTuple | boolean[] | null;
  short_answers?: string[] | null;
  match_items?: DropdownMatchItem[] | null;
  explanation: string;
  difficulty: Difficulty;
  image_url?: string | null;
  order_index: number;
  created_at: string;
}

export interface DraftQuestion {
  tempId: string;
  question_type?: QuestionType;
  passage?: string;
  content: string;
  options: string[];
  option_images?: (string | null)[];
  option_image_prompts?: string[];
  correct_index: number;
  correct_indices?: number[];
  tf_answers?: TrueFalseBooleanTuple;
  short_answers?: string[];
  match_items?: DropdownMatchItem[];
  explanation: string;
  difficulty: Difficulty;
  image_url?: string | null;
  needs_image?: boolean;
  image_hint?: string;
}

export interface Attempt {
  id: string;
  quiz_id: string;
  user_id: string;
  mode: QuizMode;
  score: number;
  correct_count: number;
  total_questions: number;
  duration_seconds: number;
  tab_switch_count?: number;
  omr_image_path?: string | null;
  completed_at: string;
  profile?: Profile | null;
  quiz?: Quiz | null;
}

export interface AttemptAnswer {
  id: string;
  attempt_id: string;
  question_id: string;
  selected_index: number | null;
  selected_indices?: number[] | null;
  tf_selected?: (boolean | null)[] | null;
  short_answer_text?: string | null;
  match_answers?: Record<string, string> | null;
  earned_ratio?: number;
  is_correct: boolean;
  created_at: string;
}

export interface WrongBankEntry {
  id: string;
  user_id: string;
  question_id: string;
  quiz_id: string;
  wrong_count: number;
  is_mastered: boolean;
  last_wrong_at: string;
  last_practiced_at?: string | null;
  updated_at: string;
}

export interface QuizRating {
  quiz_id: string;
  user_id: string;
  rating: number;
  comment: string;
  created_at: string;
  updated_at: string;
  profile?: Pick<
    Profile,
    'id' | 'full_name' | 'student_class' | 'avatar_url' | 'last_seen_at' | 'show_active_status'
  > | null;
}

export interface QuestionReport {
  id: string;
  question_id: string;
  reporter_id: string;
  reason: string;
  resolution_note?: string | null;
  status: 'open' | 'resolved';
  created_at: string;
  question?: Pick<Question, 'id' | 'content' | 'order_index' | 'quiz_id'> | null;
  reporter?: Pick<Profile, 'id' | 'full_name' | 'student_class'> | null;
}

export type NotificationType =
  | 'mutual_attempt'
  | 'new_quiz'
  | 'new_follower'
  | 'friend_ping'
  | 'report_resolved'
  | 'admin_edited'
  | 'question_reported'
  | 'app_review'
  | 'quiz_rated'
  | 'collection_order_pending'
  | 'collection_unlocked'
  | 'donation_received'
  | 'weekly_leaderboard_award';

export interface NotificationMetadata {
  quiz_title?: string;
  score?: number;
  correct_count?: number;
  total_questions?: number;
  mode?: QuizMode;
  share_code?: string;
  is_mutual?: boolean;
  msg_code?: number;
  custom_text?: string;
  question_order?: number;
  target_type?: 'quiz' | 'study_note' | 'course';
  target_id?: string;
  target_title?: string;
  edit_note?: string;
  report_reason?: string;
  resolution_note?: string;
  question_id?: string;
  rating?: number;
  comment?: string;
  is_update?: boolean;
  order_id?: string;
  order_code?: string;
  amount_vnd?: number;
  collection_id?: string;
  collection_title?: string;
  donation_id?: string;
  donor_name?: string;
  is_anonymous?: boolean;
  amount?: number;
  transfer_code?: string;
  status?: string;
  package_code?: string;
  week_key?: string;
  week_label?: string;
  category?: 'learner' | 'creator';
  rank?: number;
  total_xp?: number;
  shield_bonus?: number;
  other_attempts_count?: number;
  unique_learners_count?: number;
}

export interface NotificationItem {
  id: string;
  user_id: string;
  actor_id: string | null;
  type: NotificationType;
  quiz_id: string | null;
  metadata: NotificationMetadata;
  is_read: boolean;
  created_at: string;
  actor?: Pick<
    Profile,
    'id' | 'full_name' | 'avatar_url' | 'last_seen_at' | 'show_active_status'
  > | null;
}

export type DonationStatus = 'pending' | 'paid';
export type DonationSource = 'sepay' | 'manual';

export interface Donation {
  id: string;
  user_id: string | null;
  donor_name: string;
  is_anonymous: boolean;
  amount: number;
  package_code: string;
  transfer_code: string;
  sepay_tx_id: string | null;
  status: DonationStatus;
  source: DonationSource;
  note: string;
  created_at: string;
  paid_at: string | null;
  profile?: Pick<
    Profile,
    | 'id'
    | 'full_name'
    | 'student_class'
    | 'faculty'
    | 'school'
    | 'avatar_url'
    | 'equipped_badge_id'
    | 'last_seen_at'
    | 'show_active_status'
  > | null;
}
