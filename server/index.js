const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");
const axios = require("axios");
const textToSpeech = require("@google-cloud/text-to-speech");

// Carica le variabili dalle posizioni possibili, indipendentemente dalla cwd
require("dotenv").config({ path: path.join(__dirname, ".env") });

const app = express();
app.use(express.json());
app.use(cors({ origin: "*" }));

// Percorsi
const VOCI_FILE = path.join(__dirname, "vociDisponibili.json");
const CAMPIONARIO_DIR = path.join(__dirname, "vociCampionario");

// Assicurati che la cartella esista
if (!fs.existsSync(CAMPIONARIO_DIR)) {
    fs.mkdirSync(CAMPIONARIO_DIR, { recursive: true });
}

// Serve i file demo
app.use("/vociCampionario", express.static(CAMPIONARIO_DIR));

// Client Google TTS
const client = new textToSpeech.TextToSpeechClient({
    keyFilename: "./rosandros-text2speech-0aac92d18d64.json",
});

app.post("/listvoices", async (req, res) => {
    try {
        const [result] = await client.listVoices();

        // Filtra solo Chirp3 italiane
        const vociChirp3 = result.voices
            .filter(v => v.name.includes("Chirp3") && v.languageCodes.includes("it-IT"))
            .map(v => v.name.replace(/^it-IT-Chirp3-HD-/, ""));

        // Leggi JSON esistente
        let vociSalvate = [];
        if (fs.existsSync(VOCI_FILE)) {
            const content = fs.readFileSync(VOCI_FILE, "utf8");
            try {
                vociSalvate = JSON.parse(content);
            } catch (err) {
                console.error("Errore parsing JSON, ricreazione file:", err);
                vociSalvate = [];
            }
        }

        // Confronta e trova nuove voci
        const nuoveVoci = vociChirp3.filter(voceApi => !vociSalvate.includes(voceApi));
        console.log("Nuove voci trovate:", nuoveVoci);

        // Genera file demo solo per le nuove voci
        for (const voce of nuoveVoci) {
            const testoDemo = `Questo è un sample della voce, e puoi usarla come speaker per generare il tuo spot.`;
            const ttsRequest = {
                input: { text: testoDemo },
                voice: { languageCode: "it-IT", name: `it-IT-Chirp3-HD-${voce}` },
                audioConfig: { audioEncoding: "MP3" },
            };

            const [ttsResponse] = await client.synthesizeSpeech(ttsRequest);
            const filePath = path.join(CAMPIONARIO_DIR, `${voce}.mp3`);
            fs.writeFileSync(filePath, ttsResponse.audioContent, "binary");
            console.log(`Generato demo per voce: ${voce}`);
        }

        // Aggiorna JSON con tutte le voci correnti e ordina alfabeticamente
        const vociAggiornate = Array.from(new Set([...vociSalvate, ...vociChirp3])).sort((a, b) => a.localeCompare(b));
        fs.writeFileSync(VOCI_FILE, JSON.stringify(vociAggiornate, null, 2));

        res.json({ voci: vociAggiornate });
    } catch (err) {
        console.error("Errore nel recupero/generazione delle voci:", err);
        res.status(500).json({ error: "Errore nel recupero/generazione delle voci" });
    }
});



app.post("/synthesize", async (req, res) => {
    try {
        const request = req.body;
        const hasText = typeof request?.input?.text === "string" && request.input.text.trim().length > 0;
        const hasMultiSpeakerTurns =
            Array.isArray(request?.input?.multiSpeakerMarkup?.turns) &&
            request.input.multiSpeakerMarkup.turns.length > 0;

        if (!hasText && !hasMultiSpeakerTurns) {
            return res.status(400).json({
                error: "Fornire input.text oppure input.multiSpeakerMarkup.turns.",
            });
        }

        const [response] = await client.synthesizeSpeech(request);
        res.json({
            success: true,
            audioContent: response.audioContent.toString("base64"),
        });
    } catch (err) {
        console.error("Errore TTS:", err);
        const statusCode = err.code === 3 ? 400 : 500;
        res.status(statusCode).json({
            error: err.details || err.message || "Errore durante la sintesi vocale",
        });
    }
});

// ElevenLabs
const ELEVENLABS_BASE_URL = "https://api.elevenlabs.io";
const ELEVENLABS_PREVIEW_DIR = path.join(__dirname, "vociCampionarioElevenLabs");
const ELEVENLABS_PREVIEW_TEXT = "Questo è un sample della voce, e puoi usarla come speaker per generare il tuo spot.";
const ELEVENLABS_PREVIEW_VERSION = 2;

if (!fs.existsSync(ELEVENLABS_PREVIEW_DIR)) {
    fs.mkdirSync(ELEVENLABS_PREVIEW_DIR, { recursive: true });
}

// Elimina le anteprime generate con versioni precedenti del testo
try {
    fs.readdirSync(ELEVENLABS_PREVIEW_DIR)
        .filter((file) => file.endsWith(".mp3") && !file.endsWith(`-v${ELEVENLABS_PREVIEW_VERSION}.mp3`))
        .forEach((file) => fs.unlinkSync(path.join(ELEVENLABS_PREVIEW_DIR, file)));
} catch (cleanupError) {
    console.error("Errore pulizia anteprime ElevenLabs obsolete:", cleanupError);
}

function getElevenLabsKey() {
    const key = process.env.ELEVENLABS_API_KEY;
    if (typeof key !== "string") return "";

    let normalized = key.trim();
    if ((normalized.startsWith("\"") && normalized.endsWith("\"")) ||
        (normalized.startsWith("'") && normalized.endsWith("'"))) {
        normalized = normalized.slice(1, -1).trim();
    }

    return normalized;
}

function elevenLabsMessage(error) {
    const status = error?.response?.status;
    let payload = error?.response?.data;

    if (Buffer.isBuffer(payload)) {
        try {
            payload = JSON.parse(payload.toString("utf8"));
        } catch (parseError) {
            payload = null;
        }
    }

    const detail = payload?.detail;
    if (typeof detail === "string") return detail;
    if (detail?.code === "paid_plan_required") {
        return "Questa voce richiede un piano ElevenLabs a pagamento: le voci della libreria non sono utilizzabili via API con il piano gratuito.";
    }
    if (detail?.code === "voice_limit_reached" || detail?.code === "max_voice_limit_reached" || /voice[ _]limit|maximum number of voices/i.test(detail?.message || "")) {
        return "Limite voci ElevenLabs raggiunto: rimuovi una voce oppure passa a un piano superiore.";
    }
    if (detail?.message) return detail.message;
    if (Array.isArray(detail) && detail[0]?.msg) return detail[0].msg;
    if (status === 401) return "Chiave API ElevenLabs non valida.";
    if (status === 402) return "Crediti o piano ElevenLabs insufficienti per questa richiesta.";
    if (status === 429) return "Limite di richieste ElevenLabs raggiunto. Riprova tra poco.";
    return error?.message || "Errore durante la richiesta a ElevenLabs.";
}

function elevenLabsStatus(error, fallback = 500) {
    const status = error?.response?.status;
    if ([400, 401, 402, 403, 404, 422, 429].includes(status)) return status;
    return fallback;
}

async function requestElevenLabsAudio(url, body, apiKey, requestedFormat) {
    const normalizedFormat =
        typeof requestedFormat === "string" ? requestedFormat.trim().toLowerCase() : "";
    const wantsWav = !normalizedFormat || normalizedFormat.startsWith("wav");
    const candidates = wantsWav ? ["wav_44100", "wav_24000"] : ["mp3_44100_128"];
    const mimeType = wantsWav ? "audio/wav" : "audio/mpeg";
    let lastError;

    for (let index = 0; index < candidates.length; index += 1) {
        try {
            const response = await axios.post(url, body, {
                headers: {
                    "xi-api-key": apiKey,
                    "Content-Type": "application/json",
                    Accept: mimeType,
                },
                params: { output_format: candidates[index] },
                responseType: "arraybuffer",
            });
            return { response, mimeType };
        } catch (error) {
            lastError = error;
            const canFallback =
                index < candidates.length - 1 && error?.response?.status === 403;
            if (!canFallback) throw error;
        }
    }

    throw lastError;
}

async function getElevenLabsCharacterUsage(apiKey) {
    const response = await axios.get(`${ELEVENLABS_BASE_URL}/v1/user/subscription`, {
        headers: { "xi-api-key": apiKey, Accept: "application/json" },
    });
    const data = response.data || {};
    return {
        characterCount: Number(data.character_count) || 0,
        characterLimit: Number(data.character_limit) || 0,
    };
}

async function checkElevenLabsCharacterBudget(apiKey, requiredCharacters) {
    let usage;
    try {
        usage = await getElevenLabsCharacterUsage(apiKey);
    } catch (error) {
        return {
            allowed: false,
            status: elevenLabsStatus(error, 502),
            error: `Impossibile verificare il limite caratteri ElevenLabs: ${elevenLabsMessage(error)}`,
        };
    }

    const { characterCount, characterLimit } = usage;
    if (characterLimit <= 0) return { allowed: true };

    const remaining = Math.max(0, characterLimit - characterCount);
    if (characterCount >= characterLimit) {
        return {
            allowed: false,
            status: 402,
            error: `Limite caratteri ElevenLabs raggiunto (${characterCount.toLocaleString("it-IT")} / ${characterLimit.toLocaleString("it-IT")}). Le generazioni sono sospese fino al rinnovo del piano.`,
        };
    }
    if (requiredCharacters > 0 && requiredCharacters > remaining) {
        return {
            allowed: false,
            status: 402,
            error: `Servono ${requiredCharacters.toLocaleString("it-IT")} caratteri, ma ne restano solo ${remaining.toLocaleString("it-IT")} nel piano ElevenLabs. Riduci il testo oppure aspetta il rinnovo.`,
        };
    }
    return { allowed: true, remaining };
}

function normalizeVoiceSettings(settings) {
    const normalized = {};
    if (!settings || typeof settings !== "object") return normalized;

    for (const key of ["stability", "similarity_boost", "style", "speed"]) {
        const value = Number(settings[key]);
        if (Number.isFinite(value)) normalized[key] = value;
    }
    if (typeof settings.use_speaker_boost === "boolean") {
        normalized.use_speaker_boost = settings.use_speaker_boost;
    }

    return normalized;
}

app.get("/elevenlabs/voices", async (req, res) => {
    const apiKey = getElevenLabsKey();
    if (!apiKey) {
        return res.status(500).json({ error: "Chiave API ElevenLabs non configurata sul server." });
    }

    try {
        const headers = { "xi-api-key": apiKey, Accept: "application/json" };
        let data;

        try {
            const response = await axios.get(`${ELEVENLABS_BASE_URL}/v2/voices`, {
                headers,
                params: { page_size: 100 },
            });
            data = response.data;
        } catch (v2Error) {
            const response = await axios.get(`${ELEVENLABS_BASE_URL}/v1/voices`, { headers });
            data = response.data;
        }

        const voices = (Array.isArray(data?.voices) ? data.voices : [])
            .filter((voice) => voice?.voice_id)
            .map((voice) => ({
                voiceId: voice.voice_id,
                name: voice.name || voice.voice_id,
                description:
                    voice.description ||
                    Object.values(voice.labels || {})
                        .filter(Boolean)
                        .join(" · "),
                category: voice.category || "",
                previewUrl: voice.preview_url || null,
            }));

        res.json({ voices });
    } catch (error) {
        console.error("Errore voci ElevenLabs:", elevenLabsMessage(error));
        res.status(elevenLabsStatus(error)).json({ error: elevenLabsMessage(error) });
    }
});

app.get("/elevenlabs/models", async (req, res) => {
    const apiKey = getElevenLabsKey();
    if (!apiKey) {
        return res.status(500).json({ error: "Chiave API ElevenLabs non configurata sul server." });
    }

    try {
        const response = await axios.get(`${ELEVENLABS_BASE_URL}/v1/models`, {
            headers: { "xi-api-key": apiKey, Accept: "application/json" },
        });

        const models = (Array.isArray(response.data) ? response.data : [])
            .filter((model) => model?.model_id && model.can_do_text_to_speech !== false)
            .map((model) => ({
                id: model.model_id,
                name: model.name || model.model_id,
                description: model.description || "",
                maxCharacters: model.maximum_text_length_per_request || null,
            }));

        res.json({ models });
    } catch (error) {
        console.error("Errore modelli ElevenLabs:", elevenLabsMessage(error));
        res.status(elevenLabsStatus(error)).json({ error: elevenLabsMessage(error) });
    }
});

app.get("/elevenlabs/subscription", async (req, res) => {
    const apiKey = getElevenLabsKey();
    if (!apiKey) {
        return res.status(500).json({ error: "Chiave API ElevenLabs non configurata sul server." });
    }

    try {
        const response = await axios.get(`${ELEVENLABS_BASE_URL}/v1/user/subscription`, {
            headers: { "xi-api-key": apiKey, Accept: "application/json" },
        });

        const data = response.data || {};
        const tier = typeof data.tier === "string" ? data.tier : "";

        res.json({
            tier,
            isFree: tier.toLowerCase() === "free",
            status: data.status || "",
            characterCount: Number(data.character_count) || 0,
            characterLimit: Number(data.character_limit) || 0,
            characterRefreshPeriod: data.character_refresh_period || "",
            nextCharacterCountResetUnix: Number(data.next_character_count_reset_unix) || null,
            voiceSlotsUsed: Number(data.voice_slots_used) || 0,
            voiceLimit: Number(data.voice_limit) || 0,
            professionalVoiceSlotsUsed: Number(data.professional_voice_slots_used) || 0,
            professionalVoiceLimit: Number(data.professional_voice_limit) || 0,
            voiceAddEditCounter: Number(data.voice_add_edit_counter) || 0,
            maxVoiceAddEdits: Number(data.max_voice_add_edits) || 0,
            canExtendCharacterLimit: Boolean(data.can_extend_character_limit),
            maxCharacterLimitExtension: Number(data.max_character_limit_extension) || 0,
            canExtendVoiceLimit: Boolean(data.can_extend_voice_limit),
            canUseInstantVoiceCloning: Boolean(data.can_use_instant_voice_cloning),
            canUseProfessionalVoiceCloning: Boolean(data.can_use_professional_voice_cloning),
            currentOverage: Number(data.current_overage?.amount) || 0,
            currency: data.currency || "",
            billingPeriod: data.billing_period || "",
        });
    } catch (error) {
        console.error("Errore piano ElevenLabs:", elevenLabsMessage(error));
        res.status(elevenLabsStatus(error)).json({ error: elevenLabsMessage(error) });
    }
});

app.get("/elevenlabs/library", async (req, res) => {
    const apiKey = getElevenLabsKey();
    if (!apiKey) {
        return res.status(500).json({ error: "Chiave API ElevenLabs non configurata sul server." });
    }

    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const requestedLanguage = typeof req.query.language === "string"
        ? req.query.language.trim().toLowerCase()
        : "";
    const language = /^[a-z]{2,3}$/.test(requestedLanguage) ? requestedLanguage : "";
    const requestedPage = Number.parseInt(req.query.page, 10);
    const page = Number.isInteger(requestedPage) && requestedPage >= 0 ? requestedPage : 0;
    const params = { page_size: 30, page, sort: "usage_character_count_1y" };
    if (search) params.search = search;
    if (language) params.language = language;

    try {
        const response = await axios.get(`${ELEVENLABS_BASE_URL}/v1/shared-voices`, {
            headers: { "xi-api-key": apiKey, Accept: "application/json" },
            params,
        });

        const voices = (Array.isArray(response.data?.voices) ? response.data.voices : [])
            .filter((voice) => voice?.voice_id && voice?.public_owner_id)
            .map((voice) => ({
                voiceId: voice.voice_id,
                publicOwnerId: voice.public_owner_id,
                name: voice.name || "Voce ElevenLabs",
                description: voice.description || "",
                previewUrl: voice.preview_url || null,
                category: voice.category || "",
                language: voice.language || "",
                useCase: voice.use_case || "",
                clonedByCount: Number(voice.cloned_by_count) || 0,
            }));

        res.json({
            voices,
            page,
            language,
            hasMore: Boolean(response.data?.has_more),
            totalCount: Number(response.data?.total_count) || 0,
        });
    } catch (error) {
        console.error("Errore libreria ElevenLabs:", elevenLabsMessage(error));
        res.status(elevenLabsStatus(error)).json({ error: elevenLabsMessage(error) });
    }
});

app.post(
    "/elevenlabs/voices/clone",
    express.raw({ type: "multipart/form-data", limit: "60mb" }),
    async (req, res) => {
        const apiKey = getElevenLabsKey();
        if (!apiKey) {
            return res.status(500).json({ error: "Chiave API ElevenLabs non configurata sul server." });
        }

        const contentType = req.headers["content-type"];
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
            return res.status(400).json({ error: "Caricare almeno un file audio per clonare la voce." });
        }
        if (typeof contentType !== "string" || !contentType.toLowerCase().startsWith("multipart/form-data")) {
            return res.status(400).json({ error: "Formato richiesta non valido: serve multipart/form-data." });
        }

        try {
            const response = await axios.post(`${ELEVENLABS_BASE_URL}/v1/voices/add`, req.body, {
                headers: {
                    "xi-api-key": apiKey,
                    "Content-Type": contentType,
                    Accept: "application/json",
                },
                maxBodyLength: Infinity,
                maxContentLength: Infinity,
            });

            res.json({
                voiceId: response.data?.voice_id || "",
                requiresVerification: Boolean(response.data?.requires_verification),
                libraryVoiceMatch: response.data?.library_voice_match || null,
            });
        } catch (error) {
            console.error("Errore clonazione voce ElevenLabs:", elevenLabsMessage(error));
            res.status(elevenLabsStatus(error)).json({ error: elevenLabsMessage(error) });
        }
    }
);

app.delete("/elevenlabs/voices/:voiceId", async (req, res) => {
    const apiKey = getElevenLabsKey();
    if (!apiKey) {
        return res.status(500).json({ error: "Chiave API ElevenLabs non configurata sul server." });
    }

    const voiceId = typeof req.params.voiceId === "string" ? req.params.voiceId.trim() : "";
    if (!/^[A-Za-z0-9_-]{2,64}$/.test(voiceId)) {
        return res.status(400).json({ error: "Identificativo voce non valido." });
    }

    try {
        const response = await axios.delete(
            `${ELEVENLABS_BASE_URL}/v1/voices/${encodeURIComponent(voiceId)}`,
            { headers: { "xi-api-key": apiKey, Accept: "application/json" } }
        );

        try {
            fs.readdirSync(ELEVENLABS_PREVIEW_DIR)
                .filter((file) => file.startsWith(`${voiceId}-`))
                .forEach((file) => fs.unlinkSync(path.join(ELEVENLABS_PREVIEW_DIR, file)));
        } catch (cleanupError) {
            console.error("Errore pulizia anteprime voce rimossa:", cleanupError);
        }

        res.json({ success: true, status: response.data?.status || "ok" });
    } catch (error) {
        console.error("Errore rimozione voce ElevenLabs:", elevenLabsMessage(error));
        res.status(elevenLabsStatus(error)).json({ error: elevenLabsMessage(error) });
    }
});

app.get("/elevenlabs/preview/:voiceId", async (req, res) => {
    const apiKey = getElevenLabsKey();
    if (!apiKey) {
        return res.status(500).json({ error: "Chiave API ElevenLabs non configurata sul server." });
    }

    const voiceId = typeof req.params.voiceId === "string" ? req.params.voiceId.trim() : "";
    if (!/^[A-Za-z0-9_-]{2,64}$/.test(voiceId)) {
        return res.status(400).json({ error: "Identificativo voce non valido." });
    }

    const modelId = typeof req.query.model === "string" && req.query.model.trim()
        ? req.query.model.trim().replace(/[^A-Za-z0-9_.-]/g, "")
        : "eleven_multilingual_v2";
    const cacheFilePath = path.join(
        ELEVENLABS_PREVIEW_DIR,
        `${voiceId}-${modelId}-v${ELEVENLABS_PREVIEW_VERSION}.mp3`
    );

    try {
        if (fs.existsSync(cacheFilePath) && fs.statSync(cacheFilePath).size > 500) {
            res.set("Content-Type", "audio/mpeg");
            res.set("Cache-Control", "public, max-age=86400");
            return res.sendFile(cacheFilePath);
        }

        const budget = await checkElevenLabsCharacterBudget(apiKey, ELEVENLABS_PREVIEW_TEXT.length);
        if (!budget.allowed) {
            return res.status(budget.status).json({ error: budget.error });
        }

        const response = await axios.post(
            `${ELEVENLABS_BASE_URL}/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
            {
                text: ELEVENLABS_PREVIEW_TEXT,
                model_id: modelId,
                voice_settings: { stability: 0.5, similarity_boost: 0.75 },
            },
            {
                headers: {
                    "xi-api-key": apiKey,
                    "Content-Type": "application/json",
                    Accept: "audio/mpeg",
                },
                params: { output_format: "mp3_44100_128" },
                responseType: "arraybuffer",
            }
        );

        const audioBuffer = Buffer.from(response.data);
        fs.writeFileSync(cacheFilePath, audioBuffer);

        res.set("Content-Type", "audio/mpeg");
        res.set("Cache-Control", "public, max-age=86400");
        res.send(audioBuffer);
    } catch (error) {
        console.error("Errore anteprima ElevenLabs:", elevenLabsMessage(error));
        res.status(elevenLabsStatus(error)).json({ error: elevenLabsMessage(error) });
    }
});

app.post("/elevenlabs/library/add", async (req, res) => {
    const apiKey = getElevenLabsKey();
    if (!apiKey) {
        return res.status(500).json({ error: "Chiave API ElevenLabs non configurata sul server." });
    }

    const { publicOwnerId, voiceId, name } = req.body || {};
    if (typeof publicOwnerId !== "string" || !publicOwnerId.trim() ||
        typeof voiceId !== "string" || !voiceId.trim()) {
        return res.status(400).json({ error: "Specificare publicOwnerId e voiceId della voce da aggiungere." });
    }

    const newName = typeof name === "string" && name.trim()
        ? name.trim().slice(0, 100)
        : "Voce ElevenLabs";

    try {
        const response = await axios.post(
            `${ELEVENLABS_BASE_URL}/v1/voices/add/${encodeURIComponent(publicOwnerId.trim())}/${encodeURIComponent(voiceId.trim())}`,
            { new_name: newName },
            {
                headers: {
                    "xi-api-key": apiKey,
                    "Content-Type": "application/json",
                    Accept: "application/json",
                },
            }
        );

        res.json({ voiceId: response.data?.voice_id || voiceId.trim() });
    } catch (error) {
        console.error("Errore aggiunta voce ElevenLabs:", elevenLabsMessage(error));
        res.status(elevenLabsStatus(error)).json({ error: elevenLabsMessage(error) });
    }
});

app.post("/elevenlabs/synthesize", async (req, res) => {
    const apiKey = getElevenLabsKey();
    if (!apiKey) {
        return res.status(500).json({ error: "Chiave API ElevenLabs non configurata sul server." });
    }

    const { text, voiceId, modelId, voiceSettings, outputFormat } = req.body || {};
    if (typeof text !== "string" || !text.trim()) {
        return res.status(400).json({ error: "Fornire il testo da convertire in audio." });
    }
    if (typeof voiceId !== "string" || !voiceId.trim()) {
        return res.status(400).json({ error: "Selezionare una voce ElevenLabs." });
    }

    const requestBody = {
        text: text.trim(),
        model_id: typeof modelId === "string" && modelId.trim() ? modelId.trim() : "eleven_multilingual_v2",
    };
    const settings = normalizeVoiceSettings(voiceSettings);
    if (Object.keys(settings).length > 0) requestBody.voice_settings = settings;

    const budget = await checkElevenLabsCharacterBudget(apiKey, text.trim().length);
    if (!budget.allowed) {
        return res.status(budget.status).json({ error: budget.error });
    }

    try {
        const { response, mimeType } = await requestElevenLabsAudio(
            `${ELEVENLABS_BASE_URL}/v1/text-to-speech/${encodeURIComponent(voiceId.trim())}`,
            requestBody,
            apiKey,
            outputFormat
        );

        res.json({
            success: true,
            mimeType,
            audioContent: Buffer.from(response.data).toString("base64"),
        });
    } catch (error) {
        console.error("Errore sintesi ElevenLabs:", elevenLabsMessage(error));
        res.status(elevenLabsStatus(error)).json({ error: elevenLabsMessage(error) });
    }
});

app.post("/elevenlabs/dialogue", async (req, res) => {
    const apiKey = getElevenLabsKey();
    if (!apiKey) {
        return res.status(500).json({ error: "Chiave API ElevenLabs non configurata sul server." });
    }

    const { inputs, modelId, voiceSettings, outputFormat } = req.body || {};
    if (!Array.isArray(inputs) || inputs.length === 0) {
        return res.status(400).json({ error: "Fornire almeno una battuta per la sintesi multi-speaker." });
    }

    const normalizedInputs = inputs.map((item) => ({
        text: typeof item?.text === "string" ? item.text.trim() : "",
        voiceId:
            typeof item?.voiceId === "string"
                ? item.voiceId.trim()
                : typeof item?.voice_id === "string"
                    ? item.voice_id.trim()
                    : "",
    }));
    if (normalizedInputs.some((item) => !item.text || !item.voiceId)) {
        return res.status(400).json({ error: "Ogni battuta deve avere un testo e una voce." });
    }

    const requestBody = {
        inputs: normalizedInputs.map((item) => ({ text: item.text, voice_id: item.voiceId })),
        model_id: typeof modelId === "string" && modelId.trim() ? modelId.trim() : "eleven_v4",
    };

    const settings = {};
    if (voiceSettings && typeof voiceSettings === "object") {
        const stability = Number(voiceSettings.stability);
        if (Number.isFinite(stability)) settings.stability = stability;
        const similarity = Number(
            voiceSettings.similarity !== undefined
                ? voiceSettings.similarity
                : voiceSettings.similarity_boost
        );
        if (Number.isFinite(similarity)) settings.similarity = similarity;
    }
    if (Object.keys(settings).length > 0) requestBody.settings = settings;

    const requiredCharacters = normalizedInputs.reduce(
        (total, item) => total + item.text.length,
        0
    );
    const budget = await checkElevenLabsCharacterBudget(apiKey, requiredCharacters);
    if (!budget.allowed) {
        return res.status(budget.status).json({ error: budget.error });
    }

    try {
        const { response, mimeType } = await requestElevenLabsAudio(
            `${ELEVENLABS_BASE_URL}/v1/text-to-dialogue`,
            requestBody,
            apiKey,
            outputFormat
        );

        res.json({
            success: true,
            mimeType,
            audioContent: Buffer.from(response.data).toString("base64"),
        });
    } catch (error) {
        console.error("Errore sintesi dialogo ElevenLabs:", elevenLabsMessage(error));
        res.status(elevenLabsStatus(error)).json({ error: elevenLabsMessage(error) });
    }
});

const port = Number(process.env.PORT) || 3001;
app.listen(port, "0.0.0.0", () => {
    console.log(`Server in ascolto su porta ${port}`);
    console.log(`ElevenLabs: chiave API ${getElevenLabsKey() ? "configurata" : "NON configurata"}`);
});



