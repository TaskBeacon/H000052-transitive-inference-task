export type TiTrialSpec = {
  block_kind: "training" | "test";
  block_idx: number;
  block_id: string;
  block_label: string;
  block_attempt: number;
  trial_phase: "training" | "test";
  trial_index_in_block: number;
  pair_id: string;
  pair_kind: "premise" | "probe";
  condition_id: string;
  correct_symbol: string;
  foil_symbol: string;
  stimulus_summary: string;
  seed: number;
};

export type TiBlockPlan = {
  block_kind: "training" | "test";
  block_idx: number;
  block_id: string;
  block_label: string;
  trials: TiTrialSpec[];
  trial_count: number;
};

const DEFAULT_CHAIN = ["ろ", "ま", "か", "め", "せ"];
const PREMISE_IDS = ["AB", "BC", "CD", "DE"];

function asRecord(value: unknown): Record<string, any> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : {};
}

function asArray(value: unknown): any[] {
  return Array.isArray(value) ? value : [];
}

function pairMap(settings: Record<string, unknown>): Record<string, Record<string, string>> {
  const result: Record<string, Record<string, string>> = {};
  for (const item of asArray(settings.premise_pairs)) {
    const row = asRecord(item);
    result[String(row.pair_id).toUpperCase()] = { pair_id: String(row.pair_id).toUpperCase(), correct_symbol: String(row.correct_symbol), foil_symbol: String(row.foil_symbol), pair_kind: "premise" };
  }
  const probes = asRecord(settings.probe_pairs);
  for (const [name, raw] of Object.entries(probes)) {
    const row = asRecord(raw);
    result[String(row.pair_id).toUpperCase()] = { pair_id: String(row.pair_id).toUpperCase(), correct_symbol: String(row.correct_symbol), foil_symbol: String(row.foil_symbol), pair_kind: "probe", probe_name: name };
  }
  if (Object.keys(result).length > 0) return result;
  const chain = Array.isArray(settings.chain_symbols) && settings.chain_symbols.length >= 5 ? settings.chain_symbols.map(String) : DEFAULT_CHAIN;
  return {
    AB: { pair_id: "AB", correct_symbol: chain[0], foil_symbol: chain[1], pair_kind: "premise" },
    BC: { pair_id: "BC", correct_symbol: chain[1], foil_symbol: chain[2], pair_kind: "premise" },
    CD: { pair_id: "CD", correct_symbol: chain[2], foil_symbol: chain[3], pair_kind: "premise" },
    DE: { pair_id: "DE", correct_symbol: chain[3], foil_symbol: chain[4], pair_kind: "premise" },
    BD: { pair_id: "BD", correct_symbol: chain[1], foil_symbol: chain[3], pair_kind: "probe", probe_name: "transitive" },
    AE: { pair_id: "AE", correct_symbol: chain[0], foil_symbol: chain[4], pair_kind: "probe", probe_name: "anchor" }
  };
}

function shuffle<T>(items: T[], seed: number): T[] {
  let value = seed >>> 0;
  const random = () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let idx = out.length - 1; idx > 0; idx -= 1) {
    const swap = Math.floor(random() * (idx + 1));
    [out[idx], out[swap]] = [out[swap], out[idx]];
  }
  return out;
}

function expandPattern(pattern: Record<string, any>, seed: number): string[] {
  const cycleCount = Math.max(1, Number(pattern.cycle_count ?? 1));
  const seq: string[] = [];
  for (let cycle = 0; cycle < cycleCount; cycle += 1) {
    for (const item of asArray(pattern.pair_repeats)) {
      const row = asRecord(item);
      const pairId = String(row.pair_id ?? "").toUpperCase();
      const repeat = Math.max(1, Number(row.repeat ?? 1));
      for (let idx = 0; idx < repeat; idx += 1) seq.push(pairId);
    }
  }
  return pattern.randomize ? shuffle(seq, seed) : seq;
}

function spec(options: { blockKind: "training" | "test"; blockIdx: number; blockId: string; blockLabel: string; trialIndex: number; pairId: string; pairInfo: Record<string, string>; conditionId: string; seed: number }): TiTrialSpec {
  return {
    block_kind: options.blockKind,
    block_idx: options.blockIdx,
    block_id: options.blockId,
    block_label: options.blockLabel,
    block_attempt: 1,
    trial_phase: options.blockKind,
    trial_index_in_block: options.trialIndex,
    pair_id: options.pairId,
    pair_kind: options.pairInfo.pair_kind === "probe" ? "probe" : "premise",
    condition_id: options.conditionId,
    correct_symbol: options.pairInfo.correct_symbol,
    foil_symbol: options.pairInfo.foil_symbol,
    stimulus_summary: `${options.pairId}:${options.pairInfo.correct_symbol}/${options.pairInfo.foil_symbol}`,
    seed: options.seed
  };
}

export function buildSessionPlan(settings: Record<string, unknown>): TiBlockPlan[] {
  const seed = Number(settings.overall_seed ?? 52052);
  const pairs = pairMap(settings);
  const trainingPatterns = asRecord(settings.training_block_patterns);
  const blocks: TiBlockPlan[] = [];
  for (let idx = 1; idx <= 4; idx += 1) {
    const blockKey = `block_${idx}`;
    const pattern = asRecord(trainingPatterns[blockKey]);
    const sequence = expandPattern(pattern, seed + idx * 17);
    const blockId = `training_block_${idx}`;
    const blockLabel = `Training Block ${idx}`;
    const trials = sequence.map((pairId, trialIdx) => spec({ blockKind: "training", blockIdx: idx - 1, blockId, blockLabel, trialIndex: trialIdx + 1, pairId, pairInfo: pairs[pairId], conditionId: "training_premise", seed }));
    blocks.push({ block_kind: "training", block_idx: idx - 1, block_id: blockId, block_label: blockLabel, trials, trial_count: trials.length });
  }
  const testPattern = asRecord(settings.test_block_pattern);
  const testSequence = expandPattern(testPattern, seed + 999);
  const testTrials = testSequence.map((pairId, trialIdx) => {
    const info = pairs[pairId];
    const probeName = String(info.probe_name ?? "");
    const conditionId = info.pair_kind !== "probe" ? "test_premise" : probeName === "transitive" ? "test_transitive" : "test_anchor";
    return spec({ blockKind: "test", blockIdx: 4, blockId: "final_test", blockLabel: "Final Test", trialIndex: trialIdx + 1, pairId, pairInfo: info, conditionId, seed });
  });
  blocks.push({ block_kind: "test", block_idx: 4, block_id: "final_test", block_label: "Final Test", trials: testTrials, trial_count: testTrials.length });
  return blocks;
}

function boolValue(value: unknown): boolean {
  return value === true || value === 1 || String(value).toLowerCase() === "true";
}

export function summarizeTrials(rows: Array<Record<string, unknown>>): Record<string, unknown> {
  const correct = rows.filter((row) => boolValue(row.response_correct));
  const rts = correct.map((row) => Number(row.response_rt)).filter(Number.isFinite);
  return {
    total_trials: rows.length,
    correct_trials: correct.length,
    accuracy: rows.length > 0 ? correct.length / rows.length : 0,
    overall_accuracy_pct: rows.length > 0 ? `${((correct.length / rows.length) * 100).toFixed(1)}%` : "n/a",
    mean_correct_rt_ms: rts.length > 0 ? `${((rts.reduce((sum, value) => sum + value, 0) / rts.length) * 1000).toFixed(1)} ms` : "n/a",
    timeout_count: rows.filter((row) => boolValue(row.timed_out)).length
  };
}

export function summarizeTrainingBlock(rows: Array<Record<string, unknown>>, threshold: number): Record<string, unknown> {
  const pairs: Record<string, { correct: number; total: number }> = {};
  for (const row of rows) {
    if (String(row.pair_kind) !== "premise") continue;
    const pairId = String(row.pair_id ?? "").toUpperCase();
    if (!pairs[pairId]) pairs[pairId] = { correct: 0, total: 0 };
    pairs[pairId].total += 1;
    if (boolValue(row.response_correct)) pairs[pairId].correct += 1;
  }
  const lines = PREMISE_IDS.map((pairId) => {
    const item = pairs[pairId];
    return item ? `${pairId}: ${((item.correct / item.total) * 100).toFixed(0)}%` : `${pairId}: n/a`;
  }).join("   ");
  const criterion = Object.values(pairs).length > 0 && Object.values(pairs).every((item) => item.correct / item.total >= threshold);
  return {
    ...summarizeTrials(rows),
    pair_accuracy_lines: lines,
    repeat_message: criterion ? `All premise pairs reached ${(threshold * 100).toFixed(0)}% accuracy.` : "Criterion not met in this web run; continue to the next block.",
    criterion_met: criterion
  };
}
