-- Upgrade the default daily-report template with auto data sources
-- (attendance + equipment, both project-agnostic) and replace the separate
-- khó khăn / đề xuất text fields with a single repeatable issue-list.
-- Production/progress sources need per-project task ids, so they are configured
-- per project through the admin UI (not seeded here).

UPDATE operational_report_field_templates
SET fields = '[
    {"key":"__ns","type":"section","label":"Nhân sự thi công"},
    {"key":"fulltime","type":"number","label":"Fulltime","group":"Nhân sự thi công","unit":"người","source":{"kind":"attendance","mode":"fulltime","thresholdHours":6}},
    {"key":"parttime","type":"number","label":"Part time","group":"Nhân sự thi công","unit":"người","source":{"kind":"attendance","mode":"parttime","thresholdHours":6}},
    {"key":"__tb","type":"section","label":"Thiết bị"},
    {"key":"laptop","type":"number","label":"Laptop / Máy tính","group":"Thiết bị","unit":"máy","source":{"kind":"equipment","assetDeviceTypeLike":["%laptop%","%máy tính%"],"externalTypeLike":["%laptop%","%máy tính%"]}},
    {"key":"a4","type":"number","label":"Máy A4","group":"Thiết bị","unit":"máy","source":{"kind":"equipment","assetDeviceTypeLike":["A4%"],"externalTypeLike":[]}},
    {"key":"a3","type":"number","label":"Máy A3","group":"Thiết bị","unit":"máy","source":{"kind":"equipment","assetDeviceTypeLike":["A3%"],"externalTypeLike":[]}},
    {"key":"__td","type":"section","label":"Tiến độ"},
    {"key":"nhanHoSo","type":"number","label":"Nhận hồ sơ","group":"Tiến độ","unit":"hồ sơ","cumulative":true},
    {"key":"traHoSo","type":"number","label":"Trả hồ sơ","group":"Tiến độ","unit":"hồ sơ","cumulative":true},
    {"key":"scanHoSo","type":"number","label":"Scan tài liệu (hồ sơ)","group":"Tiến độ","unit":"hồ sơ","cumulative":true},
    {"key":"scanTrang","type":"number","label":"Scan tài liệu (trang)","group":"Tiến độ","unit":"trang","cumulative":true},
    {"key":"checkScanTrang","type":"number","label":"Check scan tài liệu","group":"Tiến độ","unit":"trang","cumulative":true},
    {"key":"datTenHoSo","type":"number","label":"Đặt tên tài liệu (hồ sơ)","group":"Tiến độ","unit":"hồ sơ","cumulative":true},
    {"key":"datTenTrang","type":"number","label":"Đặt tên tài liệu (trang)","group":"Tiến độ","unit":"trang","cumulative":true},
    {"key":"__gc","type":"section","label":"Đánh giá"},
    {"key":"issues","type":"issue-list","label":"Khó khăn & Đề xuất","group":"Đánh giá"},
    {"key":"keHoachTiepTheo","type":"text","label":"Kế hoạch tiếp theo","group":"Đánh giá"}
  ]'::jsonb,
    updated_at = NOW()
WHERE id = '0c9d5f9e-4a4c-4c7f-9b2f-000000000010';
