import { TrialBuilder, set_trial_context, type StimBank, type TaskSettings } from "psyflow-web";

import type { TiTrialSpec } from "./utils";

type TiSettings = TaskSettings & Record<string, unknown>;

function numberSetting(settings: TiSettings, key: string, fallback: number): number {
  const parsed = Number(settings[key]);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function side(spec: TiTrialSpec, trialId: string | number): { left: string; right: string; correctKey: string; correctSide: string } {
  const seed = spec.seed * 1000003 + spec.block_idx * 10009 + spec.trial_index_in_block * 1009 + Number(trialId) * 97;
  const correctLeft = Math.sin(seed) - Math.floor(Math.sin(seed)) < 0.5;
  return correctLeft
    ? { left: spec.correct_symbol, right: spec.foil_symbol, correctKey: "z", correctSide: "left" }
    : { left: spec.foil_symbol, right: spec.correct_symbol, correctKey: "m", correctSide: "right" };
}

export function runTrial(trial: TrialBuilder, spec: TiTrialSpec, options: { settings: TiSettings; stimBank: StimBank }): TrialBuilder {
  const settings = options.settings;
  const leftKey = String(settings.left_key ?? "z").toLowerCase();
  const rightKey = String(settings.right_key ?? "m").toLowerCase();
  const responseKeys = [leftKey, rightKey];
  const display = side(spec, trial.trial_id);
  const correctKey = display.correctKey === "z" ? leftKey : rightKey;
  const fixationDuration = numberSetting(settings, "fixation_duration_s", 0.4);
  const responseWindow = numberSetting(settings, "response_window_s", 3);
  const feedbackDuration = numberSetting(settings, "feedback_duration_s", 0.8);
  const itiDuration = numberSetting(settings, "iti_duration_s", 0.4);

  for (const [key, value] of Object.entries({ ...spec, left_symbol: display.left, right_symbol: display.right, correct_side: display.correctSide, correct_key: correctKey })) {
    trial.setTrialState(key, value);
  }

  const fixation = trial.unit("trial_fixation").addStim(options.stimBank.get("fixation"));
  set_trial_context(fixation, { trial_id: trial.trial_id, phase: `${spec.block_kind}_fixation`, deadline_s: fixationDuration, valid_keys: [], block_id: spec.block_id, condition_id: spec.condition_id, task_factors: { stage: "fixation", pair_id: spec.pair_id, pair_kind: spec.pair_kind, block_kind: spec.block_kind }, stim_id: "fixation" });
  fixation.show({ duration: fixationDuration });

  const pair = trial.unit("pair_display").addStim(
    options.stimBank.get_and_format("pair_left_symbol", { symbol: display.left }),
    options.stimBank.get_and_format("pair_right_symbol", { symbol: display.right }),
    options.stimBank.get("pair_prompt_text")
  );
  set_trial_context(pair, { trial_id: trial.trial_id, phase: `${spec.block_kind}_pair_display`, deadline_s: responseWindow, valid_keys: responseKeys, block_id: spec.block_id, condition_id: spec.condition_id, task_factors: { stage: "pair_display", pair_id: spec.pair_id, pair_kind: spec.pair_kind, correct_key: correctKey, correct_side: display.correctSide, left_symbol: display.left, right_symbol: display.right }, stim_id: "pair_display" });
  pair.captureResponse({ keys: responseKeys, correct_keys: [correctKey], duration: responseWindow, terminate_on_response: true });

  if (spec.block_kind === "training") {
    const feedback = trial.unit("training_feedback").addStim((snapshot) => {
      const responseKey = String(snapshot.units.pair_display?.response ?? "").toLowerCase();
      const responded = responseKeys.includes(responseKey);
      return options.stimBank.get(!responded ? "training_feedback_timeout" : responseKey === correctKey ? "training_feedback_correct" : "training_feedback_incorrect");
    });
    set_trial_context(feedback, { trial_id: trial.trial_id, phase: "training_feedback", deadline_s: feedbackDuration, valid_keys: [], block_id: spec.block_id, condition_id: spec.condition_id, task_factors: { stage: "training_feedback", pair_id: spec.pair_id }, stim_id: "training_feedback" });
    feedback.show({ duration: feedbackDuration });
  }

  const iti = trial.unit("trial_iti").addStim(options.stimBank.get("fixation"));
  set_trial_context(iti, { trial_id: trial.trial_id, phase: `${spec.block_kind}_iti`, deadline_s: itiDuration, valid_keys: [], block_id: spec.block_id, condition_id: spec.condition_id, task_factors: { stage: "iti", pair_id: spec.pair_id, block_kind: spec.block_kind }, stim_id: "fixation" });
  iti.show({ duration: itiDuration });

  trial.finalize((snapshot, _runtime, helpers) => {
    const responseState = snapshot.units.pair_display ?? {};
    const responseKey = String(responseState.response ?? "").toLowerCase();
    const responded = responseKeys.includes(responseKey);
    const rt = typeof responseState.rt === "number" && Number.isFinite(responseState.rt) ? responseState.rt : null;
    helpers.setTrialState("responded", responded);
    helpers.setTrialState("response_key", responded ? responseKey : "");
    helpers.setTrialState("response_rt", rt);
    helpers.setTrialState("response_correct", responded && responseKey === correctKey);
    helpers.setTrialState("timed_out", !responded);
    helpers.setTrialState("selected_symbol", responseKey === leftKey ? display.left : responseKey === rightKey ? display.right : "");
  });

  return trial;
}

export { runTrial as run_trial };
export default runTrial;
