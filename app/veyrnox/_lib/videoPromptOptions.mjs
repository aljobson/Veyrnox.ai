// Keep model settings separate from the user's prompt, including template instructions.
export function videoPromptOptions(model, selection) {
  const fields = model?.promptFields;
  if (model?.kind !== 'video' || !fields) return { switches: [], inputs: {} };
  const overrides = selection?.model === model.id ? selection.values : {};
  const switches = [], inputs = {};
  function toggle(name, key, initial, disabled = false) {
    const on = overrides[key] ?? initial;
    switches.push({ name, key, on, disabled });
    if (on !== initial) inputs[key] = on;
    return on;
  }
  if (fields.translate_prompt?.type === 'bool') toggle('translatePrompt', 'translate_prompt', true);
  if (fields.prompt_optimizer?.type === 'bool') toggle('optimizePrompt', 'prompt_optimizer', false);
  if (fields.prompt_extend?.type === 'bool') {
    const multi = fields.shot_type?.values?.includes('multi') && toggle('multipleShots', 'shot_type', false);
    if (multi) {
      inputs.shot_type = 'multi';
      inputs.prompt_extend = true;
      switches.push({ name: 'expandPrompt', key: 'prompt_extend', on: true, disabled: true });
    } else {
      toggle('expandPrompt', 'prompt_extend', false);
    }
  }
  return { switches, inputs };
}
export function changeVideoPromptOption(model, selection, key, on) {
  const values = selection?.model === model ? selection.values : {};
  return { model, values: { ...values, [key]: !on } };
}
