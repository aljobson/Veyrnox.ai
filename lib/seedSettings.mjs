// Settings for checking a draft before a model has an approved price and delivery.
// This module has no catalogue or dispatch authority. Asset bindings stay out of drafts.
export const reviewModels = {
    'seedance-2.6': 'Seedance 2.6', 'seedance-2.5': 'Seedance 2.5',
    'seedream-5.5': 'Seedream 5.5', 'seedream-5-pro': 'Seedream 5.0 Pro',
};
const ratios = ['auto', '16:9', '9:16', '1:1', '4:3', '3:4', '21:9'];
const videoModes = {
    text: 'Text to video', frames: 'First and last frames', auto: 'Automatic', reference: 'References',
    edit: 'Edit video', extend: 'Extend video',
};
const imageModes = { text: 'Text to image', image: 'Image to image', layers: 'Separate layers' };
const choose = (label, values) => ({ label, values, initial: values[0] });
const range = (label, min, max, initial = min) => ({ label, min, max, initial });
const toggle = (label, initial = false) => ({ label, initial });

export function reviewModes(id) {
    if (!Object.hasOwn(reviewModels, id)) return {};
    if (id.startsWith('seedream')) return imageModes;
    return id === 'seedance-2.5' ? { ...videoModes, upscale: 'Finish a draft' } : videoModes;
}

function imageFields(id, mode, settings) {
    const fields = { resolution: choose('Resolution', ['1K', '1.5K', '2K']) };
    const pro = id === 'seedream-5-pro';
    if (mode === 'layers') {
        fields.images = range('Source image', 1, 1);
        if (!pro) {
            fields.max_images = range('Maximum layers', 2, 100);
            fields.text_recognition = toggle('Recognise text');
        }
    } else {
        if (mode === 'image') fields.images = range('Images', 1, 10);
        fields.aspect_ratio = choose('Aspect ratio', [...ratios, '2:3', '3:2']);
        if (!pro || (mode === 'image' && (settings.images ?? 1) === 1)) {
            fields.background = choose('Background', ['opaque', 'transparent']);
        }
    }
    const transparent = fields.background && settings.background === 'transparent';
    fields.output_format = choose('File format', transparent ? ['png'] : ['jpeg', 'png']);
    return fields;
}

export function reviewFields(id, mode, settings = {}) {
    if (!Object.hasOwn(reviewModes(id), mode)) return {};
    if (id.startsWith('seedream')) return imageFields(id, mode, settings);
    const output = { output_format: choose('File format', ['mp4', 'mov']), return_last_frame: toggle('Save the last frame') };
    if (mode === 'upscale') return { resolution: choose('Resolution', ['1080p', '4k']), ...output };
    const v25 = id === 'seedance-2.5';
    const clip = mode === 'edit' || mode === 'extend';
    const fields = {
        resolution: choose('Resolution', v25 ? ['720p', '480p', '1080p', '4k'] : ['720p', '1080p', '4k']),
        aspect_ratio: choose('Aspect ratio', clip || mode === 'frames' ? ['auto'] : ratios),
        audio: toggle('Generate sound', true),
    };
    if (mode !== 'edit') fields.duration = range('Length in seconds', 4, 30, 5);
    if (mode === 'frames') fields.images = range('Frames', 1, 2);
    else if (mode !== 'text') {
        fields.images = range('Images', 0, 30, clip ? 0 : 1);
        fields.videos = range('Videos', clip ? 1 : 0, 10);
        fields.audios = range('Audio files', 0, 10);
    }
    if (v25 && settings.resolution === '480p') fields.draft = toggle('Make a draft');
    return { ...fields, ...output };
}

export function validSetting(field, value) {
    if (field.values) return field.values.includes(value);
    if (typeof field.initial === 'boolean') return typeof value === 'boolean';
    return Number.isInteger(value) && value >= field.min && value <= field.max;
}

// Recompute dependent controls on a change, dropping hidden fields and stale values.
export function reviewDefaults(id, mode, previous = {}) {
    const fields = reviewFields(id, mode, previous);
    return Object.fromEntries(Object.entries(fields).map(([key, field]) =>
        [key, validSetting(field, previous[key]) ? previous[key] : field.initial]));
}

export function checkSettings(id, mode, values) {
    if (!values || typeof values !== 'object' || Array.isArray(values)) return 'Choose settings.';
    const fields = reviewFields(id, mode, values);
    if (!Object.keys(fields).length || Object.keys(values).some(key => !Object.hasOwn(fields, key))) {
        return 'Check the model and mode.';
    }
    for (const [key, field] of Object.entries(fields)) {
        if (!Object.hasOwn(values, key) || !validSetting(field, values[key])) return 'Check ' + field.label.toLowerCase() + '.';
    }
    if (mode === 'reference' && !values.images && !values.videos && !values.audios) return 'Add at least one reference.';
    return '';
}

export function reviewGuidance(id, mode, values) {
    const lines = [];
    if (mode === 'upscale') lines.push('Requires a completed 480p draft from this model less than 14 days old.');
    if (mode === 'edit') lines.push('Uses the source video length.');
    if (mode === 'frames') lines.push(values.images === 2
        ? 'The first image starts the video. The second image ends it.' : 'The image starts the video.');
    if (id === 'seedream-5-pro' && values.background === 'transparent') lines.push('The source image must contain an alpha channel.');
    return lines;
}
