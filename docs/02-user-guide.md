# 02 — Hướng Dẫn Sử Dụng / Interactive User Guide

> Tài liệu này hướng dẫn từng bước cách vận hành **AegisPulse Mission Control** — từ sân khấu tương tác **War-Room 60 FPS**, 4 pha kịch bản **Living SRE Incident**, công cụ tiêm lỗi **Wave 13 Chaos Injector**, cho tới **6 mô-đun phòng Lab chuyên sâu** và quy trình chạy hệ thống full-stack cục bộ.

---

## 1. Thanh Điều Khiển Chính & Phím Tắt Studio / Top Header & Keyboard Shortcuts

### Tiếng Việt & English Quick Reference
Thanh điều khiển cố định phía trên (`<header>`) cho phép truy cập tức thì các chức năng toàn cục mà không làm gián đoạn sân khấu War-Room:
- **Docs & Tech / Tài Liệu (`data-testid="project-docs-launcher"`):** Mở trình đọc tài liệu 4 phần (tự động tạm dừng vòng lặp đồ họa nền qua sự kiện `tvt:pause-bg-webgl` để giải phóng 100% tài nguyên GPU trong lúc đọc).
- **Commands (`Ctrl+K` / `Cmd+K`):** Mở **Command Palette** để tìm nhanh mọi phòng Lab, đổi giao diện, đổi ngôn ngữ hoặc mở bản quyền.
- **Shortcuts (`?`):** Bật/tắt bảng tra cứu phím tắt nhanh ở góc dưới bên phải.
- **EN / VI (`L`):** Chuyển đổi song ngữ Anh — Việt theo thời gian thực (lưu trạng thái vào `localStorage` qua khóa `aegispulse-lang`).
- **Light Mode / Dark Mode:** Chuyển đổi giữa **Dark Emerald-Teal War-Room** (`#030d10`) và **Daylight Studio** (`#f2faf7`), lưu qua `aegispulse-theme`.
- **License / Bản Quyền:** Mở hộp thoại cấu hình bản quyền doanh nghiệp kèm mã VietQR MBBank tự sinh không phụ thuộc CDN ngoài và xuất báo giá `.md` chuẩn UTF-8 BOM.

| Phím Tắt / Shortcut | Hành Động / Action | Ghi Chú An Toàn / Behavior |
| :---: | :--- | :--- |
| `1` – `6` | Chuyển nhanh giữa 6 Mô-đun Workbench | Tự động bỏ qua khi con trỏ đang nhập liệu trong `INPUT`/`TEXTAREA` |
| `Space` | Tạm dừng / Tiếp tục mô phỏng sân khấu | Thoát chế độ tua lịch sử (`scrubTickMs`) nếu đang tua ngược |
| `R` | Khôi phục toàn cụm (`Heal`) & đặt lại zoom `100%` | Xóa sạch 4 vector lỗi Chaos và nối lại 10 tuyến cáp quang |
| `Ctrl + Wheel` | Thu phóng sân khấu War-Room (`75%..175%`) | Cuộn chuột bình thường luôn cuộn trang mượt, không bị chiếm chuột |
| `L` | Đổi ngôn ngữ `EN` / `VI` | Cập nhật tức thì toàn bộ nhãn HUD và 6 mô-đun Lab |
| `Ctrl + K` | Mở / Đóng Command Palette | Điều hướng nhanh bằng bàn phím |
| `Esc` | Đóng mọi hộp thoại (Docs, Palette, License, Shortcuts) | Tự động khôi phục vòng lặp sân khấu sau khi đóng Docs |

---

## 2. Điều Khiển Sân Khấu War-Room 60 FPS / War-Room Stage Controls

Khu vực trung tâm (`DstChaosArenaCanvas.tsx`) luôn được giữ nguyên trạng thái (`persistent mount`) dù bạn chuyển bất kỳ mô-đun Lab nào bên dưới.

### Bước 1: Thao tác trực tiếp trên bản đồ Raft 5 vùng
Chọn một trong 3 công cụ ở góc trên bên trái thanh cockpit, sau đó nhấp trực tiếp lên các đường cáp cong hoặc 5 thành trì lục giác (`SG-PRIMARY`, `AU-SYD`, `JP-EAST`, `EU-WEST`, `US-EAST`):
1. **Cut Link / Cắt Link (`SCISSORS`):** Nhấp vào bất kỳ tuyến nối liên vùng nào trong 10 tuyến full-mesh để cắt đứt hoặc hàn nối lại. Giữ phím `Shift + Click` để chuyển nhanh tuyến đó sang trạng thái suy giảm `+220ms`.
2. **Crash Node / Sập Node (`CRASH_NODE`):** Nhấp vào bất kỳ thành trì vùng nào (hoặc dùng 5 nút bật/tắt nguồn nhanh `SG`, `AU`, `JP`, `EU`, `US` ở thanh đáy) để đánh sập node và quan sát cuộc bầu chọn Leader Raft sang `Term` mới.
3. **+220ms (`DEGRADE_LINK`):** Tiêm jitter trễ mạng `+220ms` vào tuyến cáp mục tiêu để quan sát độ trễ lan truyền gói tin `AppendEntries` và nhịp đập tim.

### Bước 2: Kịch bản tác chiến 1 chạm & chuyển đổi động cơ đồng thời
- **Chaos Split-Brain / Chia Rẽ 2v3:** Cắt đồng loạt 6 tuyến cáp liên phân vùng, kích hoạt bức tường đỏ **PARTITION WALL · 2v3** tách nhóm thiểu số (`SG-PRIMARY`, `AU-SYD`) khỏi nhóm đa số (`JP-EAST`, `EU-WEST`, `US-EAST`). Nhóm đa số `3/5` bầu Leader mới trong khi Leader cũ ở nhánh `2/5` bị khóa cứng ở trạng thái `STALE_LEADER_FENCED`.
- **Blast 500x Storm / Bão 500x:** Bắn đồng loạt 500 yêu cầu đổi voucher `500,000 VND` (`Stock = 1`) vào cụm.
- **Chuyển đổi 3 động cơ đồng thời (Concurrency Engine Switcher):**
  - `Naive RMW`: Không có khóa bảo vệ — thử bấm **Blast 500x Storm** để tận mắt thấy cảnh báo đỏ **`VIOLATION · LEAKS`** và gói tin đỏ `DOUBLE_SPEND_LEAK`.
  - `SQL CAS`: Chỉ dùng khóa lạc quan `ROWVERSION` tại tầng SQL — chống rò rỉ nhưng chịu tải cao và độ trễ đuôi tăng mạnh.
  - `Redis Lua`: Kiến trúc chuẩn Con Cung (`AEGIS_LUA_WAL`) — 499 request thua bị chặn hổ phách `409 FENCE` ngay tại Redis, chỉ duy nhất `1` giao dịch thắng đi vào SQL WAL với kết quả **`LINEARIZABLE · 0 LEAKS`**.
- **Thermal View / Nhiệt HDR:** Bật lớp đẳng nhiệt quanh 5 vùng và tập trung soi bản đồ nhiệt logarit **Gil Tene HDR** ở tầng dưới sân khấu (cũng có thể nhấp trực tiếp vào vùng Heatmap phía dưới canvas để bật/tắt).
- **Zoom Controls (`-`, `100%`, `+`):** Phóng đại từ `75%` đến `175%` hoặc dùng `Ctrl + Wheel` để quan sát rõ cụm node và nhân vật SRE Commander.

---

## 3. Biên Đạo 4 Pha Living SRE Incident / 4-Phase Living World Choreography

Thanh **Living SRE Incident** nằm ngay trên canvas điều phối toàn bộ hoạt ảnh nhân vật, tàu lưu lượng, khiên năng lượng và drone tự phục hồi (`sreActivityDirector.ts`):

| Pha / Phase | Nút Điều Khiển | Diễn Biến Trên Sân Khấu & Thông Số Đồng Bộ |
| :---: | :--- | :--- |
| **Phase 1** | **Nominal 50K** (`nominal_50k`) | Lưu lượng `50,400 RPS`, `p99 = 11.8ms`, SLO `99.98%`. 10 tàu lưu lượng màu cyan bay đều qua Redis Lua & 5 vùng Raft; SRE Commander theo dõi màn hình xanh (`MONITOR`). |
| **Phase 2** | **Retry Storm** (`retry_storm`) | Xung `148K SURGE`, `p99 = 38.4ms`. Tự động tiêm `Packet Loss` + `Noisy Neighbor` + bão `500x` voucher; 14 đầu dò bão `503` màu đỏ thẫm lao vào bị **Breaker Shield** hổ phách-ngọc đánh bật kèm tia lửa (`DEFEND`). |
| **Phase 3** | **Auto-Heal Bot** (`auto_heal`) | Tự động tiêm `DB Replica Lag` lên tuyến chính rồi phóng 3 **Emerald Auto-Healer Drones** từ bàn chỉ huy bay vòng cung tới chiếu laser hàn vá shard, kéo `p99 < 15ms` (`DISPATCH`). |
| **Phase 4** | **99.99% SLO** (`slo_locked`) | Khôi phục toàn cụm (`Heal`), phát xung radar xanh ngọc lục bảo quét qua cả 5 thành trì đóng dấu `99.99% OK`; SRE Commander giơ tay duyệt xanh (`VERIFIED`). |

- **Auto-Cycle / Tự Chuyển:** Bật công tắc `Auto-Cycle` để hệ thống tự động trình diễn tuần hoàn cả 4 pha (mỗi pha `6.5` giây theo `DEFAULT_PHASE_DURATION_SEC = 6.5`).
- **Tương tác trực tiếp:** Bạn có thể nhấp trực tiếp vào **Bàn Chỉ Huy SRE Commander** ở góc dưới bên phải topology để nhảy ngay sang pha kế tiếp.

---

## 4. Tua Lịch Sử Jepsen & Tiêm Lỗi Chaos Wave 13 / Time-Travel Scrubber & Chaos Panel

### Dòng Thời Gian Jepsen & Mã Seed Tiền Định (Đáy Sân Khấu)
1. Nhập số nguyên bất kỳ vào ô `SEED #` (mặc định `48291`) hoặc bấm **New Seed** để khởi tạo một chuỗi mô phỏng `Mulberry32` mới hoàn toàn tái lập được.
2. Sau khi thực hiện vài thao tác cắt cáp hoặc bắn bão, bấm **Replay / Phát Lại** để chạy lại đúng toàn bộ danh sách `recordedCommands` từ `t = 0ms` và xác minh tính tiền định 100%.
3. Kéo thanh trượt **Jepsen Linearizability Scrubber** hoặc nhấp vào các chấm sự kiện màu trên 5 dải vùng (`SG`, `AU`, `JP`, `EU`, `US`) để đóng băng thời gian tại từng mốc mili-giây và kiểm tra nhật ký sự kiện chi tiết.

### Bảng Telemetry & Tiêm Lỗi Chaos (Cột Phải)
- **Card 1 (FPS, Quorum & Verdict):** Hiển thị đồng hồ đơn nguồn chuẩn Rule 14 (`60 FPS · X.Xms | GPU/SW`), trạng thái Leader/Term hiện tại, phán quyết tuyến tính hóa và 3 bộ đếm `200 OK`, `409 Fence`, `Leaks`.
- **Card 2 (Wave 13 Chaos Injector):** Bật/tắt độc lập 4 vector lỗi theo thời gian thực:
  - `Packet Loss (12%)`: Kích hoạt retry với exponential backoff (`maxRetries = 2`, `retryTimeoutUs = 80,000`).
  - `Redis Failover`: Chuyển sang `ROWVERSION_CAS` và tăng tải thermal throttle `35%`.
  - `Noisy Neighbor`: Đẩy cường độ nhiễu hàng xóm lên `0.82` tạo đuôi hàng đợi hàm mũ.
  - `DB Replica Lag (+220ms)`: Làm suy giảm tuyến liên vùng chính và cộng trễ `22ms` + jitter `18ms`.
- **Card 3 (HDR SLO & Queue Math):** Quan sát trực tiếp `P50`, `P95`, `P99`, `P99.9` từ 2,560 bucket HDR, mức cảnh báo Google SRE (`OK` -> `TICKET_2X` -> `PAGE_6X` -> `CRITICAL_14.4X`), `Error Budget`, `MTTR (Monotonic)` và hàng đợi **Little's Law (`L = lambda * W`, `rho`)**.

---

## 5. Khám Phá 6 Mô-Đun Phòng Lab Chuyên Sâu / Exploring the 6 Deep Workbench Modules

Sử dụng Card 4 ở cột phải, thanh tab của `WorkbenchDeepSuite`, hoặc phím `1`–`6` để chuyển đổi mượt giữa 6 phòng Lab:

1. **Module 1 — Voucher 500x & SHA-256 (`voucher`):**
   - Thử đổi tên `Retry Customer` trong **SHA-256 Idempotency-Key Replay Inspector** để thấy mã băm đổi màu ngay lập tức và chuyển phán quyết từ `200 OK · CACHED REPLAY` sang `409 CONFLICT · PAYLOAD MUTATED`.
   - Chạy đua 500 request trong `VoucherRaceArena` so sánh 3 kiến trúc (`Naive`, `UPDLOCK`, `Con Cung Redis Lua + ROWVERSION`).
2. **Module 2 — 5-Region Raft Quorum (`quorum`):**
   - Trong `QuorumFailoverLab` & `MultiRegionRaftDeck`, cắt cáp từng vùng (`vn-hcm`, `sg-sin`, `jp-tyo`, `eu-fra`, `us-iad`) hoặc nhấp vào Follower khỏe mạnh để chuyển quyền Leader không mất dữ liệu; khi còn `< 3/5` vùng, hệ thống khóa ghi `READ_ONLY_FENCE`.
3. **Module 3 — Rate Limiter & SQL 5M (`ratelimit-sql`):**
   - Điều chỉnh thanh trượt **Burst Intensity**, **Bucket Capacity**, **Refill Rate** và kịch bản `2x Boundary Spike` trong `RateLimiterLab` để so sánh Fixed Window (tràn biên `10,000 RPS`), Token Bucket (có đồng hồ bình token SVG), và Redis Sliding-Window Log (`0` overshoot + xem trước header `HTTP 429` + mã `.NET 10` / Lua copy được).
   - Trong `SqlPlanAdvisorLab`, chuyển đổi 3 giai đoạn tối ưu bảng `5,000,000` dòng (Stage 1 `28.4ms` -> Stage 2 `1.8ms` -> Stage 3 `0.42ms`).
4. **Module 4 — OTel Waterfall & SRE RAG (`traces-rag`):**
   - Khám phá chuỗi span W3C trong `TraceWaterfallPanel`, điều chỉnh trọng số `alpha` (`0.0` BM25 thuần -> `0.5` Hybrid RRF -> `1.0` Dense thuần) trong `HybridRagPlayground` (thử nhập câu hỏi ngoài miền như công thức nấu ăn để kiểm chứng bộ lọc chống ảo giác `ABSTAINED`), và thực thi từng bước trong `IncidentRunbookExecutor` rồi xuất file Post-Mortem `.md` / `.json` chuẩn UTF-8 BOM.
5. **Module 5 — 250K Flame & Arena (`flame-arena`):**
   - Kéo thanh tải `10K -> 250K RPS`, đổi runtime `.NET 10` / `Go`, nhấp phóng to khung stack CPU/GC trong `LoadStressFlamegraph`, và nhấn `Race All 3` để so sánh 3 động cơ trên `LivePacketTopologyCanvas` + `EngineRaceArena`.
6. **Module 6 — K6 5K-RPS & A4 Proof (`k6-pdf`):**
   - Tải trực tiếp kịch bản `k6-concung-5000rps-voucher.js`, xuất hồ sơ kiến trúc A4 (`AegisPulse-ConCung-Architecture-Proof-A4.md`), xem bảng benchmark thực nghiệm và kéo thanh trượt **ROI Calculator** (`Peak RPS`, `Basket Value`, `Legacy P99`) để tính doanh thu được bảo vệ hàng tháng và hàng năm.

---

## 6. Chạy Hệ Thống Full-Stack Cục Bộ / Running the Local Full-Stack Environment

```bash
# 1. Khoi chay toan bo 7 container (Nginx, .NET 10 API, Python RAG, Postgres 16, Redis 7, OTel, Prometheus)
docker compose up --build

# 2. Chay kiem tai k6 5,000 RPS vao .NET 10 API (port 5080)
k6 run -e BASE_URL=http://localhost:5080 -e TARGET_RPS=5000 -e VOUCHER_STOCK=100 benchmarks/k6-voucher-5000rps.js

# 3. Chay bo kiem thu Frontend & Build production
cd web/mission-control
npm install
npm test
npm run build
```

Cổng dịch vụ cục bộ sau khi `docker compose up --build`:
- Mission Control Web (Nginx + Strict CSP): `http://localhost:8080`
- `.NET 10` Distributed SRE & Voucher API: `http://localhost:5080/health` và `http://localhost:5080/metrics`
- `Python 3.12` FastAPI Hybrid RAG Agent: `http://localhost:8090/health`
- Prometheus v3 UI: `http://localhost:9090` | OpenTelemetry Collector OTLP: `4317` (gRPC) / `4318` (HTTP)
