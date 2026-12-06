# 01 — Tổng Quan Dự Án / Project Overview: AegisPulse Distributed SRE

> **Author / Tác giả:** Trương Văn Tình — *Full-Stack .NET & Applied AI Solution Architect (Ex-Con Cung Corporation Core Retail ERP)*
> **Live Control Plane:** `https://tvt987.github.io/aegispulse-distributed-sre/`
> **Repository Root:** `aegispulse-distributed-sre` (`web/mission-control` + `backend/` + `services/`)

---

## 1. Bối Cảnh & Bài Toán Thực Tế / Real-World Domain Problem

### Tiếng Việt
Trong mạng lưới bán lẻ quy mô toàn quốc như **Con Cung Corporation (700+ siêu thị vật lý kết hợp ứng dụng thương mại điện tử)**, các chiến dịch Flash-Sale voucher giá trị cao (`500,000 VND`, tồn kho giới hạn `Stock = 1` hoặc `100` trên bảng `dbo.Vouchers` quy mô `5,000,000+` dòng) thường tạo ra xung lưu lượng vượt **`5,000+ RPS`** chỉ trong `500ms` đầu tiên.

Các hệ thống bán lẻ truyền thống thường sụp đổ vì 5 lỗi dây chuyền nghiêm trọng:
1. **Lỗ hổng tràn biên 2x ở Fixed-Window Rate Limiter:** Bộ đếm cửa sổ cố định đặt lại tại mốc giây chẵn cho phép lọt tới **`2.00x` ngưỡng giới hạn (`10,000 RPS` thay vì `5,000 RPS`)** khi xung Flash-Sale vắt ngang biên giây (`t = 4.5s..5.5s`), đánh sập connection pool SQL Server phía sau.
2. **Lỗi chi tiêu kép TOCTOU (`SELECT` rồi mới `UPDATE`):** Hàng trăm luồng song song cùng đọc `RemainingStock = 1` trước khi giao dịch đầu tiên kịp commit, làm rò rỉ **`14–38` voucher `500,000 VND`** chỉ trong một đợt đua 500 request — tương đương thiệt hại hàng tỷ đồng doanh thu ròng trên 700+ cửa hàng.
3. **Quét toàn bảng EF Core & leo thang khóa (`ROW -> TABLE` Lock Escalation):** Truy vấn chưa có covering index trên `dbo.Vouchers + dbo.VoucherRedemptions` phải quét **`14,200` trang logic (`110.9 MB`)**, mất **`28.4 ms`** và tiêu tốn **`125 MB`** ChangeTracker heap.
4. **Hiệu ứng đoàn tàu chờ khóa (`UPDLOCK` Lock Convoy):** Khóa bi quan giữ đúng `0` double-spend nhưng ép `499` SPID xếp hàng tuần tự, đẩy **`p99 = 640 ms`**, **SQL CPU = `94%`** và kéo tụt thông lượng xuống **`~780 RPS`**.
5. **Ghi song song Split-Brain đa vùng & ảo giác khi trực sự cố:** Khi đứt cáp quang biển tách cụm 5 vùng thành `2` vs `3`, nhánh thiểu số không bị rào chắn (`READ_ONLY_FENCE`) sẽ tiếp tục duyệt voucher trái phép; đồng thời các trợ lý AI thuần vector dễ bịa câu lệnh sửa lỗi khi gặp mã lỗi chính xác (`HTTP 409`, `503`, `EVALSHA`, `ROWVERSION`).

### English
Across nationwide retail chains operating **700+ POS stores and mobile checkout channels**, high-value flash-sale voucher campaigns (`500,000 VND` single-use or strictly capped inventory across `5,000,000+` rows) trigger burst contention exceeding **`5,000+ RPS`** within milliseconds. AegisPulse Distributed SRE is a full-stack, compiled, load-tested, and CI-verified distributed engineering platform proving how to eliminate all five compounding failure modes simultaneously while preserving **`p99 < 45 ms`** and **`0.00%` double-spending**.

---

## 2. Mục Tiêu Hệ Thống & Chỉ Số SLO / System Goals & Quantitative SLOs

| Chỉ Tiêu / Engineering KPI | Baseline Cũ / Legacy Anti-Pattern | Mục Tiêu AegisPulse / Verified Target | Bằng Chứng Trong Repo / Codebase Proof |
| :--- | :--- | :--- | :--- |
| **Tỷ Lệ Chi Tiêu Kép / Double-Spend Rate** | `14–38` voucher rò rỉ / 500 req | **`0` (`0.00%` bất biến tuyến tính)** | `backend/src/AegisPulse.Domain/Vouchers/VoucherRedemptionEngine.cs` |
| **Độ Trễ Đuôi / Checkout P99 Latency** | `640 ms` (`UPDLOCK`) / `118 ms` (Naive) | **`~38 ms` (`< 45 ms` SLO)** | `benchmarks/k6-voucher-5000rps.js` & `ADR-001` |
| **Thông Lượng Đỉnh / Peak Throughput** | `780 RPS` (`UPDLOCK`) | **`5,200+ RPS` bền vững** | `V5SqlQuorumAndThroughputTests.cs` (`> 5,000 ops/sec` 10K-op race) |
| **Tràn Biên Rate-Limiter / Boundary Leak** | `+10,000 RPS` (`2.00x` Fixed Window) | **`0` overshoot** (Redis Sliding-Window Log) | `RateLimiterSimulator.cs` & `rateLimiterEngine.ts` |
| **Chi Phí Truy Vấn SQL / Logical Reads (5M Rows)** | `14,200` pages (`28.4 ms`, `125 MB`) | **`14` pages (`1.8 ms`) / `0` burst hits (`0.42 ms`)** | `SqlExecutionPlanAdvisor.cs` & `sqlPlanAdvisorEngine.ts` |
| **Đồng Thuận Đa Vùng / Multi-Region Consensus** | Split-Brain Dual-Writer | **Raft 5 vùng (`>= 3/5`), `2/5 READ_ONLY_FENCE`** | `QuorumFailoverEvaluator.cs` & `dstChaosClusterEngine.ts` |
| **Truy Hồi SRE / Hybrid RAG Groundedness** | Ảo giác khi hỏi ngoài miền | **`100%` Recall@1, `1.00` MRR, `100%` OOD Abstention** | `services/aegis-sre-agent-python/app/rag_engine.py` |

---

## 3. Các Năng Lực Cốt Lõi / Flagship Capabilities

1. **Persistent 60 FPS War-Room Hero Stage (`DstChaosArenaCanvas.tsx`):**
   - Bản đồ cụm Raft 5 vùng toàn cầu (`SG-PRIMARY`, `AU-SYD`, `JP-EAST`, `EU-WEST`, `US-EAST`) kết nối trực tiếp tới trung tâm **Redis Lua Atomic Fence** và **SQL Server ROWVERSION WAL**.
   - Công cụ kéo cắt cáp quang trực tiếp (`Cut Link`), đánh sập node (`Crash Node`), tiêm jitter `+220ms`, kịch bản 1 chạm **Chaos Split-Brain 2v3** và **Blast 500x Storm**, đi kèm thanh tua lịch sử **Jepsen Linearizability Scrubber** chạy trên PRNG tiền định `Mulberry32` (mã seed mặc định `#48291`).
2. **Wave 13 Exact Integer HDR Histogram & Google SRE Burn-Rate Engine (`chaosSloStressEngine.ts` & `ChaosSloStressEngine.cs`):**
   - Biểu đồ độ trễ logarit **Gil Tene HDR** `2,560` bucket (`BigUint64Array` / `ulong[]`, phạm vi `0..60,000,000 us`, sai số lượng tử `<= 0.78125%`, hoàn toàn dùng phép toán bit nguyên `Math.clz32` / `BitOperations.LeadingZeroCount`, loại bỏ 100% sai số dấu phẩy động).
   - Tính toán **Google SRE Error Budget Burn-Rate** bằng số nguyên PPM (`OK`, `TICKET_2X`, `PAGE_6X`, `CRITICAL_14.4X`), **MTTR đơn điệu (Monotonic MTTR)** chống mốc thời gian lỗi thời, và mô hình hàng đợi **Little's Law M/M/1 (`L = lambda * W`)**.
   - Khớp bit-for-bit giữa Frontend TypeScript và Backend `.NET 10` thông qua tệp chuẩn chung `tests/golden_vectors.json`.
3. **6 Mô-Đun Phòng Lab Chuyên Sâu (`WorkbenchDeepSuite.tsx`):**
   - **Module 1:** Đua 500 Request Voucher (`VoucherRaceArena.tsx`) + Trình kiểm tra dấu vân tay **SHA-256 `Idempotency-Key` Replay Inspector** (`200 Cached` vs `409 Mutated Payload`).
   - **Module 2:** Phòng Lab Quorum 5 Vùng & Chia rẽ Split-Brain (`QuorumFailoverLab.tsx` + `MultiRegionRaftDeck.tsx`).
   - **Module 3:** So sánh 3 thuật toán Rate-Limiter `5,000 RPS` (`RateLimiterLab.tsx`) + Bộ tối ưu kế hoạch thực thi SQL Server 5 triệu dòng (`SqlPlanAdvisorLab.tsx`).
   - **Module 4:** Thác truy vết **OpenTelemetry W3C Trace Waterfall** (`TraceWaterfallPanel.tsx`), **Hybrid RAG Playground** (`BM25 + 384-d Dense + RRF k=60`), **Autonomous ReAct SRE Diagnosis**, và **Incident Runbook Executor** xuất báo cáo Post-Mortem UTF-8 BOM (`.md` & `.json`).
   - **Module 5:** **250K RPS Load Stress & CPU/GC Flamegraph** (`LoadStressFlamegraph.tsx`) + **3-Engine 60fps Packet Arena** (`LivePacketTopologyCanvas.tsx` + `EngineRaceArena.tsx`).
   - **Module 6:** Kịch bản kiểm tải `k6` 5,000 RPS tải về trực tiếp, Hồ sơ kiến trúc A4 Con Cung, bảng Benchmark thực nghiệm `.NET 10` / `Python 3.12`, và bộ tính toán ROI kinh doanh.

---

## 4. Hệ Sinh Thái Living World 60 FPS / Wave 18 Living World SRE Actors

Tầng sân khấu trung tâm không còn là sơ đồ tĩnh mà vận hành như một phòng chỉ huy SRE sống động (`src/engines/sreActivityDirector.ts` + `src/components/livingSreActorsCanvas.ts`) với **0 cấp phát bộ nhớ trên heap mỗi khung hình (zero per-frame heap allocation)**:

| Nhân Vật / Actor Trong Sân Khấu | Pool Tiền Cấp Phát | Vai Trò & Tương Tác Trực Quan |
| :--- | :---: | :--- |
| **SRE On-Call Commander Avatar** | 1 tổ hợp nhân vật + Bàn Chỉ Huy | Ngồi tại bàn điều khiển có 2 màn hình mini-oscilloscope (`P99 LIVE` / `503 CLAMP` và `5-SHARD`), đèn báo Pager/SLO, nhịp thở, chớp mắt tự nhiên (~3.45s), biểu cảm & cử chỉ tay thay đổi theo 4 pha (`monitoring`, `alert_command`, `dispatching`, `approved`). Nhấp thẳng vào bàn chỉ huy để chuyển pha kế tiếp. |
| **Cyan Traffic Drone Shuttles** | `10` shuttles (`SHUTTLE_COUNT = 10`) | Bay dọc theo `10` tuyến cong nối 5 vùng Raft với Redis Lua Fence và SQL ROWVERSION WAL; tốc độ tăng giảm theo tải pha (`1.0x` tới `1.32x`) và đổi sang màu xanh ngọc khi khóa chuẩn `99.99% SLO`. |
| **Crimson 503 Cascade Storm Probes** | `14` probes (`STORM_PROBE_COUNT = 14`) | Xuất kích trong pha **Retry Storm**, lao thẳng về Redis Fence và Leader hiện hành, va chạm rồi bị bật ngược khỏi **Circuit-Breaker Energy Shield** kèm tia lửa vàng/ngọc (`32`-spark pool). |
| **Emerald SRE Auto-Healer Drones** | `3` drones (`REPAIR_DRONE_COUNT = 3`) | Cất cánh từ bãi phóng mini trên Bàn Chỉ Huy trong pha **Auto-Heal Bot**, bay vòng cung tới các shard suy giảm và chiếu tia laser hàn vá khôi phục `p99 < 15ms`. |
| **99.99% SLO Emerald Radar Sweep** | Vòng quét toàn cụm | Lan tỏa từ Bàn Chỉ Huy phủ qua toàn bộ 5 thành trì Raft trong pha **99.99% SLO**, đóng dấu huy hiệu `99.99% OK` trên từng node khỏe mạnh. |

---

## 5. Giá Trị Kinh Doanh & Hiệu Quả Kỹ Thuật / Business & Engineering ROI

- **Bảo vệ trực tiếp biên lợi nhuận bán lẻ:** Triệt tiêu 100% tổn thất do voucher double-spending (`0 VND` rò rỉ thay vì hàng tỷ VND trên mạng lưới 700+ cửa hàng), đồng thời ngăn chặn chargeback khi mạng di động POS thử lại yêu cầu (`Idempotency-Key` SHA-256).
- **Giảm chi phí hạ tầng cơ sở dữ liệu:** Loại bỏ `99.8%` lưu lượng thua cuộc ngay tại biên Redis Lua (`1` truy vấn SQL thay vì `1,000` truy vấn cho mỗi đợt đua 500 request), đưa tải CPU SQL Server từ `94%` xuống `~14%` mà không cần nâng cấp phần cứng đắt đỏ.
- **Tăng tỷ lệ chuyển đổi checkout & rút ngắn MTTR:** Giảm `p99` từ `640 ms` xuống `< 38 ms`, kết hợp Circuit Breaker (`503` fast-fail `< 0.1 ms`), Hybrid RAG không ảo giác (`p95 = 1.24 ms`), và Runbook tự động giúp đội ngũ SRE cô lập và phục hồi sự cố trong vài giây.
- **Sẵn sàng kiểm chứng đa nền tảng:** Chạy trực tiếp trên trình duyệt không cần cold-start (`Deterministic Twin`), hoặc triển khai full-stack Docker Compose gồm `.NET 10 API`, `Python 3.12 RAG Agent`, `PostgreSQL 16`, `Redis 7`, `OpenTelemetry Collector`, và `Prometheus v3`.
