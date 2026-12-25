// AI pictures. The model paints only the scene; the portal draws the plate on top,
// because image models often get letters and digits wrong.
const LOOKS = {
  garage: 'a black sports coupe in a dark underground garage with red light and a wet floor',
  fog: 'a black sports coupe with its headlights on in thick morning fog on an empty road',
  city: 'a dark sports coupe on a city street at night with soft bokeh lights',
  hills: 'a dark sports coupe on a road through green hills with stone walls and olive trees, late afternoon',
  snow: 'a black SUV on a snowy mountain road at dusk',
  desert: 'a white SUV on a desert road at sunset',
};

export async function paintScene({ apiKey, look, idea }) {
  const base = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
  const prompt = `Cinematic wide car photograph: ${idea || LOOKS[look] || LOOKS.garage}. `
    + 'Realistic, moody light, sharp detail, unbranded car. The car sits in the lower half of the frame. Keep the upper half simple '
    + 'and calm, because a product will be placed there. The car has no number plate. No text, letters, digits, logos or people.';
  let res;
  try {
    res = await fetch(`${base}/images/generations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2.6-flare',
        quality: process.env.OPENAI_IMAGE_QUALITY || 'medium',
        size: '1536x1024',
        output_format: 'jpeg',
        output_compression: 85,
        prompt,
      }),
      signal: AbortSignal.timeout(180_000),
    });
  } catch {
    throw new Error('The AI picture service did not answer. Try again in a minute.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) throw new Error('OpenAI did not accept the key. Check it in Settings.');
    throw new Error(`OpenAI could not make the picture: ${data.error?.message ?? `error ${res.status}`}`);
  }
  const b64 = data.data?.[0]?.b64_json;
  if (!b64) throw new Error('OpenAI sent back no picture. Try again.');
  return Buffer.from(b64, 'base64');
}
