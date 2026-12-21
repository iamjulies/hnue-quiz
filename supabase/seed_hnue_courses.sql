-- ============================================================================
-- HNUE QUIZ — SEED 54 OFFICIAL HNUE COURSES
-- Target project: tmkhcachbvsrzfvisrub
-- Exact categories matching COURSE_CATEGORIES in src/lib/courses.ts:
--   'Chuyên ngành Hóa học' (22)
--   'Nghiệp vụ Sư phạm'    (12)
--   'Lý luận & Môn chung'  (7)
--   'Toán - Tin & Ngoại ngữ' (9)
--   'GD Quốc phòng'        (4)
-- Total: 22 + 12 + 7 + 9 + 4 = 54 courses
-- Idempotent: safe to re-run (updates category/name/description on conflict).
-- ============================================================================

-- Remove any mistaken placeholder codes seeded earlier with wrong categories
delete from public.courses
where code in ('POLI102', 'POLI103', 'POLI105', 'EDUC101', 'ENGL101', 'ENGL102')
  and not exists (select 1 from public.quizzes q where q.course_id = courses.id)
  and not exists (select 1 from public.study_notes n where n.course_id = courses.id);

insert into public.courses (code, name, category, description, icon, color, is_official, school)
values
  -- 1. Chuyên ngành Hóa học (22 học phần)
  ('CHEM251E', 'Nguyên lý Hóa học 1', 'Chuyên ngành Hóa học', 'Cấu tạo nguyên tử, liên kết hóa học, nhiệt động học và động hóa học.', 'Atom', 'emerald', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM252E', 'Nguyên lý Hóa học 2', 'Chuyên ngành Hóa học', 'Cân bằng dung dịch, axit-bazơ, điện hóa học và tính chất các nguyên tố.', 'FlaskConical', 'teal', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM486E', 'Hoá lý 1', 'Chuyên ngành Hóa học', 'Nhiệt động học hóa học, cân bằng pha và cân bằng hóa học.', 'Flame', 'cyan', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM254E', 'Hóa lý 2 - Động hóa', 'Chuyên ngành Hóa học', 'Động học hình thức, cơ chế phản ứng và xúc tác hóa học.', 'Activity', 'sky', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM255E', 'Hóa lý 3 - Điện hoá', 'Chuyên ngành Hóa học', 'Dung dịch điện ly, pin điện, thế điện cực và điện phân.', 'Zap', 'blue', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM388E', 'Hoá lý 4 (Hoá lượng tử)', 'Chuyên ngành Hóa học', 'Cơ học lượng tử ứng dụng trong nguyên tử, phân tử và liên kết hóa học.', 'Sparkles', 'indigo', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM256E', 'Vô cơ 1 - Các nguyên tố nhóm A', 'Chuyên ngành Hóa học', 'Hóa học các nguyên tố khối s và p: tính chất, phản ứng và ứng dụng.', 'Hexagon', 'emerald', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM365E', 'Vô cơ 2 - Các nguyên tố nhóm B', 'Chuyên ngành Hóa học', 'Hóa học kim loại chuyển tiếp, phức chất và hóa học phối trí.', 'Hexagon', 'teal', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM257E', 'Hữu cơ 1 - Đại cương Hidrocacbon', 'Chuyên ngành Hóa học', 'Cấu trúc phân tử, đồng phân, cơ chế phản ứng và các hidrocacbon.', 'Hexagon', 'amber', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM366E', 'Hữu cơ 2 - Hợp chất hữu cơ có nhóm chức', 'Chuyên ngành Hóa học', 'Dẫn xuất halogen, ancol, phenol, ete, anđehit, xeton và axit cacboxylic.', 'Beaker', 'orange', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM367E', 'Hữu cơ 3 (Amines, dị vòng,...)', 'Chuyên ngành Hóa học', 'Hợp chất chứa nitơ, dị vòng, cacbohidrat, amino axit và polime.', 'Beaker', 'amber', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM470E', 'Tổng hợp Hữu cơ', 'Chuyên ngành Hóa học', 'Chiến lược tổng hợp ngược và các phương pháp tổng hợp hữu cơ hiện đại.', 'FlaskConical', 'orange', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM489E', 'Cân bằng Ion trong dung dịch', 'Chuyên ngành Hóa học', 'Cân bằng axit-bazơ, tạo phức, kết tủa và oxi hóa-khử trong dung dịch.', 'Droplets', 'cyan', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM490E', 'Các phương pháp phân tích thể tích', 'Chuyên ngành Hóa học', 'Chuẩn độ axit-bazơ, tạo phức, oxi hóa-khử và kết tủa.', 'TestTube', 'sky', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM491E', 'Các phương pháp phân tích công cụ', 'Chuyên ngành Hóa học', 'Phân tích quang phổ, điện hóa và sắc ký hiện đại.', 'BarChart3', 'indigo', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM372E', 'Các PP phổ NC cấu trúc hoá học', 'Chuyên ngành Hóa học', 'Phổ UV-Vis, IR, NMR và MS trong xác định cấu trúc phân tử.', 'Waves', 'violet', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM368E', 'Hóa môi trường', 'Chuyên ngành Hóa học', 'Hóa học khí quyển, thủy quyển, đất và ô nhiễm môi trường.', 'Leaf', 'green', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM375E', 'Hóa học xanh', 'Chuyên ngành Hóa học', '12 nguyên tắc hóa học xanh và quy trình sản xuất bền vững.', 'Leaf', 'emerald', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM376E', 'Kỹ thuật xử lý nước', 'Chuyên ngành Hóa học', 'Công nghệ xử lý nước cấp và nước thải bằng phương pháp hóa-lý-sinh.', 'Droplets', 'teal', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM462E2', 'Hóa học sự sống', 'Chuyên ngành Hóa học', 'Cấu trúc và chuyển hóa sinh học của protein, lipid, gluxit và axit nucleic.', 'Dna', 'green', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM463E', 'Thực hành Hóa học tính toán', 'Chuyên ngành Hóa học', 'Mô phỏng phân tử và tính toán lượng tử trên máy tính.', 'Cpu', 'blue', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM464E', 'Hóa học các nguyên tố đất hiếm', 'Chuyên ngành Hóa học', 'Tính chất, phức chất, tách chiết và ứng dụng của nhóm Lantan.', 'Atom', 'indigo', true, 'Trường Đại học Sư phạm Hà Nội'),

  -- 2. Nghiệp vụ Sư phạm (12 học phần)
  ('PSYC101', 'Tâm lí học giáo dục', 'Nghiệp vụ Sư phạm', 'Đặc điểm tâm lý lứa tuổi, hoạt động học tập và nhân cách học sinh.', 'Brain', 'rose', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('PSYC102', 'Giáo dục học', 'Nghiệp vụ Sư phạm', 'Những vấn đề chung của giáo dục học, lý luận giáo dục và quản lý lớp học.', 'GraduationCap', 'pink', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('PSYC104', 'Giao tiếp sư phạm', 'Nghiệp vụ Sư phạm', 'Nguyên tắc, kỹ năng và nghệ thuật giao tiếp trong môi trường giáo dục.', 'MessageCircle', 'rose', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('COMM201', 'Lý luận dạy học', 'Nghiệp vụ Sư phạm', 'Quá trình dạy học, nguyên tắc, phương pháp và hình thức tổ chức dạy học.', 'BookOpen', 'pink', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('COMM301', 'Thực hành kỹ năng giáo dục', 'Nghiệp vụ Sư phạm', 'Rèn luyện kỹ năng tổ chức hoạt động trải nghiệm và giáo dục học sinh.', 'Users', 'fuchsia', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('COMM001', 'Rèn luyện NVSP thường xuyên', 'Nghiệp vụ Sư phạm', 'Rèn luyện kỹ năng giảng dạy, viết bảng, thuyết trình và xử lý tình huống.', 'Award', 'rose', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('COMM004', 'Phát triển chương trình nhà trường', 'Nghiệp vụ Sư phạm', 'Xây dựng và phát triển chương trình giáo dục theo định hướng năng lực.', 'Layers', 'pink', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('COMM005', 'Đánh giá trong giáo dục', 'Nghiệp vụ Sư phạm', 'Kiểm tra, đánh giá năng lực học sinh, thiết kế ma trận đề và thang đo.', 'ClipboardCheck', 'rose', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM258E', 'Lý luận và PPDH Hóa học', 'Nghiệp vụ Sư phạm', 'Phương pháp dạy học đặc thù môn Hóa học ở trường phổ thông.', 'FlaskConical', 'pink', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM362E', 'Xây dựng kế hoạch dạy học môn Hoá học', 'Nghiệp vụ Sư phạm', 'Thiết kế kế hoạch bài dạy (giáo án) theo Chương trình GDPT 2018.', 'FileText', 'fuchsia', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM380E', 'Tổ chức dạy học môn Hoá học', 'Nghiệp vụ Sư phạm', 'Kỹ thuật tổ chức dạy học, thí nghiệm biểu diễn và dạy học dự án.', 'Presentation', 'rose', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM479E', 'Thực hành dạy học tại trường SP', 'Nghiệp vụ Sư phạm', 'Tập giảng, dự giờ và rèn luyện kỹ năng dạy học môn Hóa học thực tế.', 'GraduationCap', 'pink', true, 'Trường Đại học Sư phạm Hà Nội'),

  -- 3. Lý luận & Môn chung (7 học phần)
  ('PHIS105', 'Triết học Mác - Lênin', 'Lý luận & Môn chung', 'Chủ nghĩa duy vật biện chứng và chủ nghĩa duy vật lịch sử.', 'BookOpen', 'purple', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('POLI104', 'Kinh tế chính trị Mác - Lênin', 'Lý luận & Môn chung', 'Học thuyết giá trị, giá trị thặng dư và kinh tế thị trường định hướng XHCN.', 'Scale', 'violet', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('POLI106', 'Chủ nghĩa xã hội khoa học', 'Lý luận & Môn chung', 'Sứ mệnh lịch sử giai cấp công nhân, dân chủ XHCN và vấn đề dân tộc, tôn giáo.', 'Landmark', 'purple', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('POLI202', 'Tư tưởng Hồ Chí Minh', 'Lý luận & Môn chung', 'Hệ thống quan điểm toàn diện về cách mạng Việt Nam, đạo đức và văn hóa.', 'Sparkles', 'violet', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('POLI204', 'Lịch sử Đảng Cộng sản Việt Nam', 'Lý luận & Môn chung', 'Đường lối lãnh đạo của Đảng qua các thời kỳ cách mạng và đổi mới.', 'ScrollText', 'purple', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('LAW101', 'Pháp luật đại cương', 'Lý luận & Môn chung', 'Kiến thức cơ bản về nhà nước, pháp luật, Hiến pháp, Dân sự, Hình sự và Lao động.', 'Scale', 'indigo', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('COMM104', 'Nhập môn KHTN và Công nghệ', 'Lý luận & Môn chung', 'Tổng quan khoa học tự nhiên, phương pháp nghiên cứu và ứng dụng công nghệ.', 'Compass', 'violet', true, 'Trường Đại học Sư phạm Hà Nội'),

  -- 4. Toán - Tin & Ngoại ngữ (9 học phần)
  ('ENGL101E', 'Tiếng Anh 1', 'Toán - Tin & Ngoại ngữ', 'Học phần Tiếng Anh cơ bản 1 chuẩn đầu ra HNUE.', 'Languages', 'blue', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('ENGL102E', 'Tiếng Anh 2', 'Toán - Tin & Ngoại ngữ', 'Học phần Tiếng Anh cơ bản 2 chuẩn đầu ra HNUE.', 'Languages', 'sky', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('ENGL103E', 'Tiếng Anh 3', 'Toán - Tin & Ngoại ngữ', 'Học phần Tiếng Anh cơ bản 3 chuẩn đầu ra HNUE.', 'Languages', 'blue', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('ENGL104E', 'Tiếng Anh 4', 'Toán - Tin & Ngoại ngữ', 'Học phần Tiếng Anh trung cấp 4 chuẩn đầu ra HNUE.', 'Languages', 'indigo', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('ENGL105E', 'Tiếng Anh 5', 'Toán - Tin & Ngoại ngữ', 'Học phần Tiếng Anh trung cấp 5 chuẩn đầu ra HNUE.', 'Languages', 'blue', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('MATH137', 'Thống kê xã hội học', 'Toán - Tin & Ngoại ngữ', 'Xác suất, ước lượng tham số, kiểm định giả thuyết, chi-bình phương và hồi quy.', 'BarChart3', 'sky', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('MATH159', 'Phép tính vi tích phân hàm một biến', 'Toán - Tin & Ngoại ngữ', 'Giới hạn, đạo hàm, vi phân, tích phân và chuỗi số.', 'Sigma', 'cyan', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('MATH160', 'Nhập môn lý thuyết ma trận', 'Toán - Tin & Ngoại ngữ', 'Ma trận, định thức, hệ phương trình tuyến tính, trị riêng và chuỗi Markov.', 'Grid3x3', 'amber', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('COMP106', 'Nhập môn Khoa học máy tính', 'Toán - Tin & Ngoại ngữ', 'Thuật toán, biểu diễn dữ liệu, tư duy lập trình và cơ sở tin học.', 'Code', 'indigo', true, 'Trường Đại học Sư phạm Hà Nội'),

  -- 5. GD Quốc phòng (4 học phần)
  ('DEFE105', 'HP1: Đường lối QP và AN của ĐCSVN', 'GD Quốc phòng', 'Đường lối quốc phòng toàn dân và an ninh nhân dân của Đảng.', 'Shield', 'green', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('DEFE106', 'HP2: Công tác QP và AN', 'GD Quốc phòng', 'Công tác quốc phòng, an ninh trong tình hình mới.', 'ShieldCheck', 'emerald', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('DEFE205', 'HP3: Quân sự chung', 'GD Quốc phòng', 'Điều lệnh đội ngũ, bản đồ địa hình quân sự và phòng chống vũ khí.', 'Compass', 'green', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('DEFE206', 'HP4: Kỹ thuật chiến đấu bộ binh và chiến thuật', 'GD Quốc phòng', 'Kỹ thuật bắn súng tiểu liên AK, ném lựu đạn và chiến thuật bộ binh.', 'Target', 'teal', true, 'Trường Đại học Sư phạm Hà Nội')
on conflict (code) do update set
  name = excluded.name,
  category = excluded.category,
  description = excluded.description,
  icon = excluded.icon,
  color = excluded.color,
  is_official = excluded.is_official,
  school = excluded.school;
