/* Gemini solo clasifica señales públicas; no recibe consultas originales ni datos operativos. © 2026 Equipo CuidaRed – INTEC. */
import { z } from 'zod';
import { CLAVES_TEMAS } from './asistente-catalogo.js';

const salida = z.strictObject({ tema: z.enum(CLAVES_TEMAS) });
export function createGeminiClasificador({
  apiKey,
  modelo = 'gemini-2.5-flash-lite',
  fetchImpl = fetch,
} = {}) {
  return async ({ pistas, permitidos, anterior }) => {
    if (!apiKey || pistas.length === 0) return null;
    const response = await fetchImpl(
      `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        signal: AbortSignal.timeout(6500),
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text: 'Clasifica señales operativas predefinidas de CuidaRed en UN tema permitido. No hay texto original ni datos personales. offline prima sobre visitas; sin_visita prima sobre adultos; visitas+recientes significa visitas_recientes. No emitas consejo clínico ni acciones. Devuelve solo JSON {"tema":"tema permitido"}.',
              },
            ],
          },
          contents: [
            {
              role: 'user',
              parts: [{ text: JSON.stringify({ pistas, permitidos, anterior: anterior ?? null }) }],
            },
          ],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 128,
            responseMimeType: 'application/json',
            responseJsonSchema: {
              type: 'object',
              properties: { tema: { type: 'string', enum: permitidos } },
              required: ['tema'],
              additionalProperties: false,
            },
          },
        }),
      },
    );
    if (!response.ok) return null;
    const raw = await response.json();
    const texto = raw.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('');
    if (typeof texto !== 'string' || texto.length > 512) return null;
    const parsed = salida.safeParse(JSON.parse(texto));
    return parsed.success && permitidos.includes(parsed.data.tema) ? parsed.data.tema : null;
  };
}
