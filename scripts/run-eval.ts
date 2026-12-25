import { runEvaluationSuite } from '../lib/eval/runner.js';
import { MemorySandboxStore } from '../lib/store/memory-store.js';

async function main() {
  const store = new MemorySandboxStore(false);
  const { run, failedSamples } = await runEvaluationSuite(store, 300);
  console.log(`=== Dellivery AI Evaluation Report ===`);
  console.log(`Dataset: ${run.datasetLabel}`);
  console.log(`Total: ${run.totalCases} | Passed: ${run.passedCases} | Failed: ${run.failedCases}`);
  console.log(`\nAccuracy by Metric:`);
  for (const [k, v] of Object.entries(run.metricsByMetric)) {
    console.log(`  - ${k.padEnd(30)} ${String(v.accuracy).padStart(5)}% (${v.passed}/${v.total})`);
  }
  if (failedSamples.length > 0) {
    console.log(`\nSample Failures (first 5):`);
    for (const f of failedSamples.slice(0, 5)) {
      console.log(`  - ${f.caseId} [${f.language}]: ${f.failureReasons.join('; ')} | input="${f.sampleInputSafe}"`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
