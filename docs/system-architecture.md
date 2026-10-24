# Kien truc he thong QL_DA

## Muc tieu

He thong quan ly du an cho phong TKDA, bat dau tu luong admin tao va theo doi du an.

## Service map

- `web-admin`: UI cho admin.
- `project-service`: so huu du lieu va nghiep vu du an.
- `identity-service`: xac thuc admin, sau nay tach RBAC.
- `notification-worker`: doc event `project.created`, `project.updated`, `project.completed` va kich hoat health scan de sinh canh bao.
- `postgres`: database rieng cho giai doan local cua `project-service`.
- `gateway`: diem vao duy nhat cho web va API.

## Luong chinh

1. Admin mo web qua gateway.
2. Web goi `/api/projects`.
3. Gateway route sang `project-service`.
4. `project-service` luu du lieu va ghi event log.
5. `notification-worker` doc event log, debounce theo su kien va goi `POST /internal/operations/scan` bang `x-worker-token`.
6. `project-service` dung chung health engine/dashboard rule de tao notification co `dedupe_key`, dong thoi quet deadline dinh ky.
