import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Rule 5: Normalize Windows backslashes so vendor & workbench chunks never collapse into index.js
          const n = id.split('\\').join('/');

          if (
            n.includes('/node_modules/react/') ||
            n.includes('/node_modules/react-dom/') ||
            n.includes('/node_modules/scheduler/')
          ) {
            return 'react-vendor';
          }
          if (n.includes('/node_modules/lucide-react/')) {
            return 'lucide-icons';
          }
          if (
            n.includes('/src/components/DstChaosArenaCanvas') ||
            n.includes('/src/components/livingSreActorsCanvas') ||
            n.includes('/src/components/sreCanvasTextures') ||
            n.includes('/src/engines/dstChaosClusterEngine') ||
            n.includes('/src/engines/chaosSloStressEngine') ||
            n.includes('/src/engines/sreActivityDirector')
          ) {
            return 'sre-stage-core';
          }
          if (
            n.includes('/src/components/WorkbenchDeepSuite') ||
            n.includes('/src/components/VoucherRaceArena') ||
            n.includes('/src/components/RateLimiterLab') ||
            n.includes('/src/components/SqlPlanAdvisorLab') ||
            n.includes('/src/components/QuorumFailoverLab') ||
            n.includes('/src/components/MultiRegionRaftDeck') ||
            n.includes('/src/components/LoadStressFlamegraph') ||
            n.includes('/src/components/IncidentRunbookExecutor') ||
            n.includes('/src/components/LivePacketTopologyCanvas') ||
            n.includes('/src/components/EngineRaceArena') ||
            n.includes('/src/components/HybridRagPlayground') ||
            n.includes('/src/components/TraceWaterfallPanel') ||
            n.includes('/src/components/CommandPalette') ||
            n.includes('/src/components/EnterpriseLicenseModal') ||
            n.includes('/src/components/ArchitectureTopologySvg') ||
            n.includes('/src/data/empiricalBenchmarks') ||
            n.includes('/src/engine/localHybridRag') ||
            n.includes('/src/engine/localKernel') ||
            n.includes('/src/engine/dualRuntimeAdapter') ||
            n.includes('/src/engine/postMortemExporter') ||
            n.includes('/src/engines/chaosEngine') ||
            n.includes('/src/engines/loadProfilerEngine') ||
            n.includes('/src/engines/runbookEngine') ||
            n.includes('/src/engines/voucherConcurrencyEngine') ||
            n.includes('/src/engines/rateLimiterEngine') ||
            n.includes('/src/engines/sqlPlanAdvisorEngine') ||
            n.includes('/src/engines/quorumFailoverEngine') ||
            n.includes('/src/engines/vietqrEngine')
          ) {
            return 'workbench-deep';
          }
          return undefined;
        },
      },
    },
  },
});
