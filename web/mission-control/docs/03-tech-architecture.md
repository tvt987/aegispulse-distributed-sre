# 03 — Công Nghệ Bên Trong / Tech Stack & System Architecture

> Tài liệu này mổ xẻ toàn bộ kiến trúc đa ngôn ngữ (**Polyglot Monorepo**) của **AegisPulse Distributed SRE**, từ phiên bản thư viện thực tế trong `package.json`, `.csproj`, `requirements.txt`, `docker-compose.yml` cho tới các động cơ toán học tiền định, chiến lược 60 FPS trên SwiftShader/GPU thực và cơ chế bảo mật OWASP Strict CSP.

---

## 1. Bảng Công Nghệ Thực Tế / Verified Technology Stack

### Frontend Mission Control (`web/mission-control/package.json` — `v7.0.0`)

| Công Nghệ / Package | Phiên Bản Thực Tế | Vai Trò Trong Hệ Thống |
| :--- | :--- | :--- |
| **React & React DOM** | `^19.0.0` | Giao diện điều khiển phản ứng tức thì, `React.lazy` + `Suspense`, `createPortal` cho modal |
| **TypeScript** | `~5.7.2` | Kiểm tra kiểu nghiêm ngặt (`strict: true`, `noUnusedLocals: true`, `noUnusedParameters: true`) |
| **Vite** | `^6.1.0` (Build `v6.4.6`) | Bundler ESNext + `manualChunks` tách gọn vendor, stage, workbench và lazy docs |
| **Tailwind CSS & Plugin** | `^4.0.6` (`@tailwindcss/vite`) | Hệ thống token bề mặt Dark Emerald-Teal (`#030d10`) và Daylight Studio (`#f2faf7`) |
| **Lucide React** | `^0.468.0` | Bộ biểu tượng SVG vector sắc nét, thay thế 100% emoji/dingbat Unicode |
| **Vitest** | `^3.0.5` (`v3.2.7`) | Bộ kiểm thử đơn vị và đối chiếu Golden Vectors (`211+` test cases) |

### Backend & Applied AI Services (`backend/`, `services/`, `docker-compose.yml`)

| Thành Phần / Service | Công Nghệ & Phiên Bản | Tệp Định Nghĩa / Container |
| :--- | :--- | :--- |
| **Distributed SRE & Voucher API** | `.NET 10.0` (`net10.0`), ASP.NET Core Minimal API, `TreatWarningsAsErrors=true` | `backend/src/AegisPulse.Api/Program.cs` (`:5080`) |
| **High-Concurrency Lock-Free Kernel** | `.NET 10.0`, `System.Threading.Lock`, `Interlocked.CompareExchange`, `System.Threading.Channels` | `services/aegis-kernel-dotnet/src/AegisKernel.Core/Engine/AegisTransactionEngine.cs` |
| **Applied AI Hybrid RAG SRE Agent** | `Python 3.12`, `fastapi>=0.115.0`, `uvicorn>=0.32.0`, `pydantic>=2.9.0`, `httpx>=0.27.0`, `pytest>=8.3.0` | `services/aegis-sre-agent-python/app/rag_engine.py` (`:8090`) |
| **Edge Web & Reverse Proxy** | `Nginx` + Gzip + immutable `/assets/` cache (1 năm) + Strict CSP headers | `nginx.conf` (`:8080`) |
| **Data & Cache Layer** | `redis:7-alpine` (`--appendonly yes --maxmemory 256mb --maxmemory-policy noeviction`), `postgres:16-alpine` | `docker-compose.yml` (`:6379`, `:5432`) |
| **Observability Stack** | `otel/opentelemetry-collector-contrib:0.114.0`, `prom/prometheus:v3.0.0`, `k6` load runner | `infra/otel-collector-config.yaml`, `infra/prometheus.yml` (`:4317`, `:4318`, `:9090`) |

---

## 2. Kiến Trúc Mô-Đun Đa Tầng / Modular System Architecture

```text
+----------------------------------------------------------------------------------+
| Mission Control SPA (React 19 + TypeScript 5.7 + Vite 6 + Strict CSP)            |
|  +-- Persistent Hero Stage (sre-stage-core chunk, NEVER unmounted)               |
|  |     DstChaosArenaCanvas -> dstChaosClusterEngine (Mulberry32 Raft 5-Region)   |
|  |                         -> chaosSloStressEngine (2,560-slot HDR + PPM Burn)   |
|  |                         -> sreActivityDirector + livingSreActorsCanvas (60fps)|
|  |                         -> sreCanvasTextures (Offscreen Atlas + Thermal Map)  |
|  +-- Deferred Deep Workbench (+200ms lazy mount, workbench-deep chunk)           |
|  |     Module 1: VoucherRaceArena + SHA-256 Idempotency Inspector                |
|  |     Module 2: QuorumFailoverLab + MultiRegionRaftDeck                         |
|  |     Module 3: RateLimiterLab + SqlPlanAdvisorLab                              |
|  |     Module 4: TraceWaterfallPanel + HybridRagPlayground + IncidentRunbook     |
|  |     Module 5: LoadStressFlamegraph + LivePacketTopologyCanvas + EngineRace    |
|  |     Module 6: K6 5K-RPS Script + A4 Proof Export + CI Benchmarks + ROI        |
|  +-- Strictly On-Demand Portals (React.lazy -> 0 bytes at T=0)                   |
|        ProjectDocsDrawer (4 standalone ?raw .md dossiers)                        |
|        CommandPalette (Ctrl+K) · EnterpriseLicenseModal (Self-Hosted VietQR SVG) |
+----------------------------------------------------------------------------------+
                     | HTTP/JSON (OpenAPI 3.1) & Shared Golden Vectors
                     v
+----------------------------------------------------------------------------------+
| backend/AegisPulse.Api (.NET 10 Minimal API, :5080)                              |
|  GET  /health                        GET  /metrics (Prometheus text 0.0.4)       |
|  POST /api/v1/vouchers/seed          POST /api/v1/vouchers/{code}/redeem         |
|  GET  /api/v1/vouchers/{code}/audit  GET  /api/v1/sre/cluster-status             |
|  POST /api/v1/ratelimit/simulate     POST /api/v1/sql/execution-plan             |
|  POST /api/v1/cluster/quorum-evaluate POST /api/v1/sre/slo-chaos-evaluate        |
+----------------------------------------------------------------------------------+
                     |                                     |
                     v                                     v
+-----------------------------------------+   +------------------------------------+
| services/aegis-kernel-dotnet (.NET 10)  |   | services/aegis-sre-agent-python    |
|  AegisTransactionEngine                 |   |  HybridRagEngine                   |
|  SlidingWindowRateLimiter               |   |   - Okapi BM25 (k1=1.5, b=0.75)    |
|  AdaptiveCircuitBreaker                 |   |   - 384-d Blake2b Dense Embeddings |
|  Bounded Channel WAL (100,000 cap)      |   |   - RRF (k=60) + Abstention Gate   |
+-----------------------------------------+   +------------------------------------+
```

### Tách Chunk Tối Ưu (`web/mission-control/vite.config.ts`)
- `manualChunks` chuẩn hóa đường dẫn Windows (`id.split('\\').join('/')`) để tránh sụp chunk trên Windows CI:
  - `react-vendor`: `react`, `react-dom`, `scheduler`
  - `lucide-icons`: `lucide-react`
  - `sre-stage-core`: `DstChaosArenaCanvas`, `livingSreActorsCanvas`, `sreCanvasTextures`, `dstChaosClusterEngine`, `chaosSloStressEngine`, `sreActivityDirector`
  - `workbench-deep`: toàn bộ 6 mô-đun Lab chuyên sâu (chỉ mount sau `+200ms` qua `setTimeout` trong `App.tsx`)
  - `ProjectDocsDrawer`: tải động hoàn toàn theo nhu cầu (`React.lazy` + `import '../../docs/*.md?raw'`), giữ entry chunk `index.js` nhẹ khoảng `~15 kB` (`~5.3 kB` gzip).

---

## 3. Các Động Cơ Toán Học, Đồng Thời & Đối Chiếu Bit-For-Bit / Core Engines & Golden Parity

1. **Two-Layer Voucher Concurrency Engine (`VoucherRedemptionEngine.cs` + `RedisLuaGateSimulator.cs` + `RowVersionVoucherStore.cs`):**
   - **Tầng 0 (Circuit Breaker):** `CircuitBreakerStateMachine` dùng `System.Threading.Lock` + `TimeProvider` tiêm vào (`failureThreshold: 5`, `openCooldown: 15s`), trả `503 Service Unavailable` trong `< 0.1ms` khi mở mạch.
   - **Tầng 1 (Redis Lua Atomic Gate + SHA-256 `Idempotency-Key`):** Tính dấu vân tay chuẩn hóa `SHA256(CODE|customerId|STORE)` (khớp 100% giữa `SHA256.HashData` trong C# và hàm FIPS 180-4 đồng bộ `sha256HexUpper` trong `chaosSloStressEngine.ts`). Cùng key + cùng payload -> hoàn trả hóa đơn `200 OK` (`X-Idempotent-Replay: true`); cùng key + lệch payload -> chặn `409 Conflict`.
   - **Tầng 2 (SQL Server `ROWVERSION` CAS + Compensation):** Duy nhất người thắng hợp lệ cập nhật `WHERE Code = @Code AND RemainingStock >= 1 AND RowVer = @ExpectedRowVer`. Nếu tầng SQL xung đột, tầng Redis tự động bù hạn mức (`CompensateQuota`) để không bị thất thoát tồn kho ảo.
2. **Wave 13 Exact Integer Gil Tene HDR Histogram (`HdrLatencyHistogram`):**
   - Dùng đúng **`2,560` slot** (`HDR_SLOT_COUNT = (18 << 7) + 256`), mảng `BigUint64Array` (TypeScript) và `ulong[]` + `UInt128` (C#).
   - Ánh xạ giá trị micro-giây sang chỉ số slot bằng phép đếm bit 0 dẫn đầu (`31 - Math.clz32(v)` / `31 - BitOperations.LeadingZeroCount((uint)v)`), loại bỏ hoàn toàn sai số `Math.log`, đảm bảo sai số lượng tử tương đối `<= 0.78125% (1/128)` trong khoảng `0 .. 60,000,000 us`.
   - Hợp nhất 2 shard (`merge`) bằng giao thức 2 pha nguyên tử (kiểm tra tràn `UINT64_MAX` trước khi cộng), tính phân vị và tốc độ đốt lỗi Google SRE (`14.4x`, `6.0x`, `2.0x`) bằng phép nhân chéo số nguyên lớn (`BigInt` / `UInt128`).
3. **Deterministic Simulation Testing — DST (`dstChaosClusterEngine.ts`):**
   - Sử dụng bộ sinh số giả ngẫu nhiên tiền định **Mulberry32** (0 lời gọi `Math.random()`), bước thời gian cố định `DST_FIXED_STEP_MS = 20ms`, chụp snapshot lịch sử định kỳ để tua ngược Jepsen và phát lại chính xác từ `recordedCommands`.
4. **Shared Golden Vectors Parity (`tests/golden_vectors.json`):**
   - Cùng một tệp JSON chuẩn (`schemaVersion: "wave11-wave13-aegispulse-v1"`) được chạy song song bởi **Vitest Frontend** (`goldenVectorsParity.test.ts`) và **xUnit Backend** (`GoldenVectorParityTests.cs`), bảo chứng khớp số học tuyệt đối trên HDR buckets, Burn-Rate PPM, MTTR đơn điệu, SHA-256 fingerprint, Raft Quorum, Rate-Limiter 2x spike, Circuit Breaker và Little's Law M/M/1.
5. **Zero-Cost Deterministic Hybrid RAG (`services/aegis-sre-agent-python/app/rag_engine.py`):**
   - Hợp nhất **Okapi BM25 (`k1=1.5, b=0.75`)** với vector **384 chiều L2-normalized** dùng feature hashing `blake2b` trên n-gram ký tự, bigram từ và cụm từ đồng nghĩa SRE, xếp hạng lại bằng **Reciprocal Rank Fusion (`k=60`)**, kèm cổng từ chối trả lời (`min_confidence = 0.22`) đạt `100%` tránh ảo giác trên truy vấn ngoài miền.

---

## 4. Chiến Lược 60 FPS SwiftShader, 0 PointLights & Anti-Lag / Rendering & Smoothness Engineering

Sân khấu War-Room đạt hiệu năng mượt **60 FPS** trên cả GPU rời lẫn trình duyệt không đầu **SwiftShader CPU** mà không gây nóng máy hay rò rỉ bộ nhớ:

- **Kiến Trúc Canvas2D GPU-Accelerated + 0 Dynamic PointLights:** Thay vì chạy hàng chục đèn WebGL `PointLight` hay hậu xử lý bloom nặng trên SwiftShader, toàn bộ độ sâu ánh sáng, halo vùng Raft và phát sáng gói tin được kết xuất sẵn một lần vào **Offscreen Sprite Atlas (`createParticleSpriteAtlas`)** gồm 5 sprite phát sáng (`emerald`, `amber`, `crimson`, `teal`, `violet`) và **Contact Shadow Disc** (`96x96`), sau đó vẽ bằng `ctx.drawImage()` chi phí cực thấp.
- **Pre-Rendered Geodesic Backdrop & Offscreen HDR Thermal Shader (`sreCanvasTextures.ts`):**
  - Lưới kinh vĩ độ trắc địa (`createGeodesicBackdropTexture`) chỉ vẽ lại khi thay đổi kích thước hoặc giao diện sáng/tối — mỗi frame chỉ tốn đúng `1` lệnh `ctx.drawImage()`.
  - Bản đồ nhiệt logarit HDR (`createHdrThermalShaderSurface`) tính toán trực tiếp trên mảng pixel `ImageData (240x84)` chỉ khi `heatmapRevRef` tăng, không phân bổ lại bộ đệm mỗi frame.
- **Zero Per-Frame Heap Allocation & Zero `setState` Inside `rAF`:**
  - `livingSreActorsCanvas.ts` cấp phát sẵn toàn bộ bộ nhớ từ đầu (`10` shuttles, `14` storm probes, `3` repair drones, `32` impact sparks, `5` node anchors và 2 điểm nháp `SCRATCH_P0`, `SCRATCH_P2`).
  - Toàn bộ thanh số liệu telemetry (`fpsPillRef`, `p50Ref..p999Ref`, `burnRateRef`, `littleLRef`, v.v.) cập nhật trực tiếp qua DOM refs định kỳ `260ms`, triệt tiêu 100% React re-render ở tần số 60Hz.
- **Clamped Delta-Time & Adaptive SwiftShader Detection:**
  - Mọi bộ đếm vật lý và hoạt ảnh chặn `dt <= 0.05s` (`clampFrameDeltaSeconds`, `MAX_DIRECTOR_DT_SEC = 0.05`) để chống nhảy vật lý khi chuyển tab.
  - Thăm dò năng lực GPU nhẹ `1x1` (`detectCanvasRenderTier`) và lập tức gọi `WEBGL_lose_context` để giải phóng VRAM: trên SwiftShader tự động khóa `dpr = 1`, trên HiDPI GPU khóa `dpr <= 2` (`clampDevicePixelRatio`).
- **Tự Động Đóng Băng Vòng Lặp Khi Không Xem (`0% GPU`):**
  - Tự dừng `requestAnimationFrame` khi `document.hidden`, khi rời khung nhìn (`IntersectionObserver`, `threshold: 0.05`), hoặc khi mở trình đọc tài liệu / hộp thoại phát sự kiện `window.dispatchEvent(new CustomEvent('tvt:pause-bg-webgl', { detail: { paused: true } }))`.
  - Tuyệt đối không dùng CSS `backdrop-filter` trên các overlay để tránh ép trình duyệt tạo lớp tổng hợp mờ đắt đỏ.

---

## 5. Bảo Mật OWASP Strict CSP & Kỷ Luật Không Chèn HTML / Security Hardening

Cả `web/mission-control/index.html` lẫn `nginx.conf` đều khóa cứng chính sách bảo mật tầng trình duyệt:

```http
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self' blob:; object-src 'none'; base-uri 'self';
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: strict-origin-when-cross-origin
```

- **Zero External CDN Runtime Dependencies:** Ngay cả mã thanh toán VietQR trong `EnterpriseLicenseModal.tsx` cũng được dựng trực tiếp bằng ma trận `<svg>` nội bộ để tuân thủ tuyệt đối `img-src 'self' data: blob:`.
- **Zero Unsafe DOM Sinks:** Toàn bộ ứng dụng — bao gồm bộ hiển thị Markdown trong `ProjectDocsDrawer.tsx` — kết xuất bằng React JSX thuần túy: **0 `dangerouslySetInnerHTML`**, **0 `innerHTML`**, **0 `eval`**, kiểm soát giao thức liên kết chỉ cho phép `http://`, `https://`, `mailto:`, và khóa sạch UI emojis / dingbats.
