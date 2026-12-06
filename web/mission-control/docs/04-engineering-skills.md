# 04 — Kỹ Năng Kỹ Thuật Đã Dùng / Engineering Skills Matrix

> Hồ sơ năng lực này đối chiếu trực tiếp từng nhóm kỹ năng ở tầm **Principal Solution Architect & Senior/Master Full-Stack .NET / Applied AI Engineer** của **Trương Văn Tình** với bằng chứng mã nguồn cụ thể bên trong kho lưu trữ `aegispulse-distributed-sre`.

---

## 1. Ma Trận Năng Lực Tổng Quát / Principal Engineering Skills Matrix

| Nhóm Năng Lực / Competency Domain | Cấp Độ / Level | Kỹ Thuật Cốt Lõi Đã Triển Khai | Tệp Bằng Chứng Trong Repo / Codebase Evidence |
| :--- | :---: | :--- | :--- |
| **Kiến Trúc Phân Tán & Chịu Tải Cao** | Principal / Architect | Two-Layer Redis Lua + SQL `ROWVERSION` CAS, RFC `Idempotency-Key` SHA-256, 5-Region Raft Quorum Fencing, Adaptive Circuit Breaker, Rate-Limiter 5,000 RPS | `backend/src/AegisPulse.Domain/`, `docs/ADR-001-*.md`, `docs/ADR-002-*.md` |
| **Lập Trình Đồng Thời `.NET 10` Cấp Hệ Thống** | Master / Senior | `System.Threading.Lock`, `Interlocked.CompareExchange`, `System.Threading.Channels` Bounded WAL (`100,000` cap), `TimeProvider` tiêm phụ thuộc, `TreatWarningsAsErrors=true` | `backend/src/AegisPulse.Api/Program.cs`, `services/aegis-kernel-dotnet/` |
| **Toán Học Hiệu Năng & Khoa Học SRE** | Principal | Gil Tene 2,560-slot Bitwise HDR Histogram (`BigUint64Array` / `UInt128`), Google SRE PPM Burn-Rate, Monotonic MTTR, Little's Law M/M/1 Queue, Mulberry32 / SplitMix32 DST | `src/engines/chaosSloStressEngine.ts`, `backend/src/AegisPulse.Domain/Sre/ChaosSloStressEngine.cs`, `src/engines/dstChaosClusterEngine.ts` |
| **Kỹ Thuật Đồ Họa 60 FPS & Tối Ưu Trình Duyệt** | Senior / Master | Zero-allocation Canvas2D actor pools, Offscreen Sprite Atlas, `ImageData` Thermal Shader, Direct-DOM Telemetry Refs (0 rAF `setState`), `dt <= 0.05s`, SwiftShader DPR gating | `src/components/DstChaosArenaCanvas.tsx`, `src/components/livingSreActorsCanvas.ts`, `src/components/sreCanvasTextures.ts`, `src/engine/wave9Smoothness.ts` |
| **Applied AI & Hybrid RAG Không Ảo Giác** | Senior / Architect | Okapi BM25 (`k1=1.5, b=0.75`) + 384-d `blake2b` Dense Embeddings + Reciprocal Rank Fusion (`k=60`) + OOD Abstention Gate (`p95 = 1.24ms`) | `services/aegis-sre-agent-python/app/rag_engine.py`, `src/engine/localHybridRag.ts` |
| **Tối Ưu Cơ Sở Dữ Liệu Quy Mô Lớn (5M Rows)** | Senior / Architect | Covering Non-Clustered Index (`INCLUDE`), loại bỏ EF Core ChangeTracker bằng Dapper, chống `ROW -> TABLE` Lock Escalation, Write-Behind Async Outbox | `backend/src/AegisPulse.Domain/Sql/SqlExecutionPlanAdvisor.cs`, `src/engines/sqlPlanAdvisorEngine.ts` |
| **React 19 UI/UX, Bảo Mật OWASP & Kiểm Thử Đa Tầng** | Senior / Master | Lazy code-splitting (`manualChunks`), Strict CSP, Pure JSX Markdown Renderer (0 `dangerouslySetInnerHTML`), Cross-Language Golden Vector Parity, Polyglot CI/CD & Playwright E2E | `vite.config.ts`, `index.html`, `nginx.conf`, `tests/golden_vectors.json`, `.github/workflows/ci-and-deploy.yml` |

---

## 2. Phân Tích Chuyên Sâu Từng Trụ Cột Kỹ Thuật / Deep-Dive Competency Breakdown

### A. Kiến Trúc Giải Pháp & Tư Duy Trade-Off (Solution Architecture)
- **Định lượng đánh đổi thay vì phán đoán cảm tính:** Mỗi quyết định lớn đều được ghi nhận bằng **Architecture Decision Records** (`ADR-001` và `ADR-002`) kèm bảng so sánh định lượng (`Naive TOCTOU` vs `SQL UPDLOCK` vs `Redis Lua + ROWVERSION + Dapper`) và bộ mô phỏng tương tác cho phép kiểm chứng trực tiếp giả thuyết.
- **Lựa chọn nhất quán CP cho giao dịch tài chính:** Trong `QuorumFailoverEvaluator.cs` và `dstChaosClusterEngine.ts`, hệ thống chủ động hy sinh khả năng ghi ở nhánh thiểu số (`< 3/5` vùng -> `READ_ONLY_FENCE`) để bảo toàn bất biến `0.00%` chi tiêu kép, kèm cơ chế fencing token đơn điệu theo `RaftTerm`.
- **Thiết kế API chuẩn công nghiệp:** Toàn bộ 10 endpoint `.NET 10` Minimal API trả lỗi theo chuẩn **RFC 9457 ProblemDetails**, định nghĩa hợp đồng đầy đủ trong `docs/openapi.yaml` (OpenAPI 3.1) và xuất chỉ số chuẩn `Prometheus text 0.0.4` tại `/metrics`.

### B. Toán Học Hệ Thống & Thiết Kế Động Cơ Tiền Định (Math, Queueing & DST)
- **Số học nguyên chính xác tuyệt đối (Zero IEEE-754 Drift):**
  - Tránh sai số dấu phẩy động khi tính phân vị độ trễ và tỷ lệ đốt ngân sách lỗi SLO bằng cách dùng phép đếm bit nguyên `Math.clz32` / `BitOperations.LeadingZeroCount`, bộ đếm `BigUint64Array` / `ulong[]`, và nhân chéo `BigInt` / `UInt128` ở mức phần triệu (PPM).
  - Giao thức hợp nhất `HdrLatencyHistogram.merge()` thực hiện kiểm tra tràn `UINT64_MAX` hai pha (two-pass atomic check) đảm bảo không bao giờ làm hỏng histogram đích khi gặp dữ liệu biên cực đoan.
- **Deterministic Simulation Testing (Lấy cảm hứng từ FoundationDB / TigerBeetle):**
  - Toàn bộ cụm phân tán 5 vùng và bộ tiêm lỗi Chaos chạy hoàn toàn tiền định theo mã `seed` (`Mulberry32` và `SplitMix32`), ghi nhận chuỗi lệnh `recordedCommands` để phát lại bug chính xác 100% trên mọi máy và mọi phiên CI.
- **Lý thuyết hàng đợi & mật mã học đồng bộ:**
  - Mô hình hóa điểm gãy bão hòa bằng **Little's Law (`L = lambda * W`)** và M/M/1 (`NOMINAL`, `ELEVATED`, `KNEE_WARNING`, `SATURATED`).
  - Tự cài đặt hàm băm **FIPS 180-4 SHA-256** đồng bộ (`sha256HexUpper`) đạt kết quả khớp từng ký tự với `SHA256.HashData` của `.NET 10` mà không bị bất đồng bộ hoặc lệch môi trường WebCrypto.

### C. Kỹ Thuật Hiệu Năng Đồ Họa & Frontend 60 FPS (Performance Engineering)
- **Kỷ luật Zero-Allocation trong vòng lặp 60Hz:** Toàn bộ thực thể động của Living World (`10` shuttles, `14` probes, `3` drones, `32` sparks) đều được tiền cấp phát trong mảng cố định (`createLivingSreWorldRuntime`) và tái sử dụng qua con trỏ vòng `sparkCursor`, loại bỏ giật khung do Garbage Collector.
- **Tách luồng kết xuất khỏi vòng đời React:** Đưa mọi biến đếm chạy nhanh vào `useRef`, cập nhật trực tiếp `textContent` của DOM refs mỗi `260ms` và tách riêng thành phần nặng (`WorkbenchDeepSuite`, `CommandPalette`, `EnterpriseLicenseModal`, `ProjectDocsDrawer`) bằng `React.lazy` + `manualChunks` giữ ngân sách tải ban đầu T=0 tối thiểu.
- **Đo đạc minh bạch không gian lận (Unified Single-Source FPS Clock):** `createUnifiedCpuFpsClock` đo chính xác thời gian vẽ CPU thực quanh `drawWarRoomFrame`, bỏ qua `3` khung khởi động warmup, đồng thời cưỡng chế nhất quán toán học giữa FPS và ms khung hình hiển thị trên pill telemetry.

### D. Kỹ Thuật Kiểm Thử, Quan Sát & DevOps CI/CD (Testing, Observability & CI Rigor)
- **Kiểm chứng đối xứng đa ngôn ngữ (Golden Vectors Parity):** Tệp `tests/golden_vectors.json` khóa chặt sự nhất quán số học giữa Frontend TypeScript (Vitest) và Backend C# `.NET 10` (xUnit) trên 8 nhóm thuật toán cốt lõi.
- **Phủ kiểm thử toàn diện 4 tầng:**
  1. `.NET 10` Backend (`backend/AegisPulse.sln`): **43 xUnit + `WebApplicationFactory<Program>` tests** (`0` warnings dưới `TreatWarningsAsErrors=true`), gồm đua HTTP 50-luồng/100-luồng và benchmark 10,000 giao dịch song song chứng minh `> 5,000 ops/sec`.
  2. `.NET 10` Lock-Free Kernel (`services/aegis-kernel-dotnet/AegisKernel.sln`): **8 xUnit tests** kiểm chứng bất biến 1,000-luồng lock-free và 800-luồng CAS.
  3. `Python 3.12` Hybrid RAG (`services/aegis-sre-agent-python`): **5 pytest tests** đo Recall@1, MRR và từ chối ngoài miền (`100%` OOD abstention).
  4. `React 19 + TS` Mission Control (`web/mission-control`): **211+ Vitest tests** (bao gồm kiểm thử tài liệu nội bộ không emoji / không HTML injection) + **Playwright Headless E2E** kiểm tra cả `1440x900` Desktop lẫn `390x844` Mobile (`0` console errors, `0px` horizontal overflow).
- **Đường ống CI/CD khép kín (`.github/workflows/ci-and-deploy.yml`):** Tự động kiểm thử đồng thời `.NET 10`, chạy benchmark 10,000 request, kiểm thử `Python 3.12`, chạy Vitest + Vite production build, rồi tự động xuất bản lên GitHub Pages chỉ khi 100% các tầng kiểm chứng vượt qua.
- **Đóng gói chuẩn Production (`docker-compose.yml` + `infra/`):** Đầy đủ healthcheck TCP/HTTP/Redis/Postgres, cấu hình `OpenTelemetry Collector` thu thập OTLP gRPC/HTTP và xuất cho `Prometheus v3`, cùng kịch bản kiểm tải `k6` sẵn sàng tái chạy bất kỳ lúc nào.
