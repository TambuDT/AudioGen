import React, { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import "./textarea.css";
import "./elevenLabsTts.css";
import AudioPlayer from "../audioplayer/AudioPlayer";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faDownload } from "@fortawesome/free-solid-svg-icons";

const SERVER_URL = process.env.NEXT_PUBLIC_APP_ENDPOINT;

function formatNumber(value) {
  return (Number(value) || 0).toLocaleString("it-IT");
}

const FALLBACK_MODELS = [
  { id: "eleven_multilingual_v2", name: "Eleven Multilingual v2", maxCharacters: 10000 },
  { id: "eleven_turbo_v2_5", name: "Eleven Turbo v2.5", maxCharacters: 40000 },
  { id: "eleven_flash_v2_5", name: "Eleven Flash v2.5", maxCharacters: 40000 },
];

const DIALOGUE_MODELS = [
  { id: "eleven_v4", name: "Eleven v4", maxCharacters: 2000 },
  { id: "eleven_v3", name: "Eleven v3", maxCharacters: 2000 },
];
const DIALOGUE_MODEL_IDS = new Set(DIALOGUE_MODELS.map((model) => model.id));
const DIALOGUE_MAX_CHARACTERS = 2000;

const AUDIO_TAG_MODELS = new Set([
  "eleven_v3",
  "eleven_v3_conversational",
  "eleven_v4",
  "eleven_v4_turbo",
]);

const AUDIO_TAGS = [
  { tag: "[excited]", label: "Entusiasta" },
  { tag: "[happy]", label: "Felice" },
  { tag: "[whisper]", label: "Sussurro" },
  { tag: "[sad]", label: "Triste" },
  { tag: "[angry]", label: "Arrabbiato" },
  { tag: "[surprised]", label: "Sorpreso" },
  { tag: "[thoughtful]", label: "Pensieroso" },
  { tag: "[laughs]", label: "Risata" },
  { tag: "[chuckles]", label: "Risatina" },
  { tag: "[sighs]", label: "Sospiro" },
  { tag: "[short pause]", label: "Pausa breve" },
  { tag: "[long pause]", label: "Pausa lunga" },
];

function parseMultiSpeakerText(value) {
  const turns = [];
  let currentTurn = null;
  const lines = value.split(/\r?\n/);

  for (const line of lines) {
    const speakerMatch = line.match(/^\s*speaker_(\d+)\s*:\s*(.*)$/i);
    if (speakerMatch) {
      const speakerNumber = Number(speakerMatch[1]);
      if (speakerNumber !== 1 && speakerNumber !== 2) {
        return { turns: [], error: "Sono supportati solo speaker_1 e speaker_2." };
      }

      currentTurn = {
        speaker: `speaker${speakerNumber}`,
        text: speakerMatch[2].trim(),
      };
      turns.push(currentTurn);
      continue;
    }

    if (!line.trim()) {
      if (currentTurn) currentTurn.text += "\n";
      continue;
    }

    if (!currentTurn) {
      return {
        turns: [],
        error: "Ogni battuta deve iniziare con speaker_1: oppure speaker_2:.",
      };
    }
    currentTurn.text = currentTurn.text
      ? `${currentTurn.text}\n${line.trim()}`
      : line.trim();
  }

  if (turns.some((turn) => !turn.text.trim())) {
    return { turns: [], error: "Ogni speaker deve avere una battuta non vuota." };
  }

  const usedSpeakers = new Set(turns.map((turn) => turn.speaker));
  if (!usedSpeakers.has("speaker1") || !usedSpeakers.has("speaker2")) {
    return {
      turns: [],
      error: "Inserisci almeno una battuta valida per speaker_1 e speaker_2.",
    };
  }

  return { turns, error: "" };
}

function TextsectionElevenLabs({
  voice,
  onCreate,
  synthesisRequest,
  speakerMode = "single",
  speakerVoices = {},
  onSpeakerModeChange,
  onLimitBlockedChange,
}) {
  const [text, setText] = useState("");
  const [models, setModels] = useState(FALLBACK_MODELS);
  const [modelId, setModelId] = useState(FALLBACK_MODELS[0].id);
  const [stability, setStability] = useState(0.5);
  const [similarityBoost, setSimilarityBoost] = useState(0.75);
  const [style, setStyle] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [useSpeakerBoost, setUseSpeakerBoost] = useState(true);
  const [audioSrc, setAudioSrc] = useState(null);
  const [loading, setLoading] = useState(false);
  const [synthesisError, setSynthesisError] = useState("");
  const [modelsError, setModelsError] = useState("");
  const [accountUsage, setAccountUsage] = useState({
    loading: true,
    error: "",
    characterCount: 0,
    characterLimit: 0,
  });
  const [audioTagHint, setAudioTagHint] = useState("");
  const lastSynthesisRequest = useRef(synthesisRequest);
  const spotTextareaRef = useRef(null);

  const isMultiSpeaker = speakerMode === "multi";

  const loadAccountUsage = useCallback(async () => {
    try {
      const response = await axios.get(`${SERVER_URL}/elevenlabs/subscription`);
      setAccountUsage({
        loading: false,
        error: "",
        characterCount: Number(response.data?.characterCount) || 0,
        characterLimit: Number(response.data?.characterLimit) || 0,
      });
    } catch (err) {
      console.error("Errore caricamento limite caratteri ElevenLabs:", err);
      setAccountUsage((previous) => ({
        ...previous,
        loading: false,
        error: err.response?.data?.error || "Limite caratteri non disponibile.",
      }));
    }
  }, []);

  useEffect(() => {
    loadAccountUsage();
  }, [loadAccountUsage]);

  useEffect(() => {
    const controller = new AbortController();

    const loadModels = async () => {
      try {
        const response = await axios.get(`${SERVER_URL}/elevenlabs/models`, {
          signal: controller.signal,
        });
        const availableModels = Array.isArray(response.data?.models)
          ? response.data.models.filter((model) => model?.id)
          : [];

        if (availableModels.length === 0) return;

        setModels(availableModels);
        setModelId((currentModel) =>
          availableModels.some((model) => model.id === currentModel)
            ? currentModel
            : availableModels[0].id
        );
        setModelsError("");
      } catch (err) {
        if (axios.isCancel(err)) return;
        console.error("Errore caricamento modelli ElevenLabs:", err);
        setModelsError(
          "Impossibile caricare i modelli ElevenLabs: uso l'elenco predefinito."
        );
      }
    };

    loadModels();

    return () => controller.abort();
  }, []);

  const availableDialogueModels = models.filter((model) =>
    DIALOGUE_MODEL_IDS.has(model.id)
  );
  const dialogueModelOptions =
    availableDialogueModels.length > 0 ? availableDialogueModels : DIALOGUE_MODELS;
  const activeModelId = isMultiSpeaker
    ? DIALOGUE_MODEL_IDS.has(modelId)
      ? modelId
      : dialogueModelOptions[0]?.id || "eleven_v4"
    : modelId;
  const selectedSingleModel = models.find((model) => model.id === modelId);
  const selectedModel = isMultiSpeaker
    ? dialogueModelOptions.find((model) => model.id === activeModelId) || {
        id: activeModelId,
        name: activeModelId,
        maxCharacters: DIALOGUE_MAX_CHARACTERS,
      }
    : selectedSingleModel;
  const supportsAudioTags = AUDIO_TAG_MODELS.has(activeModelId);
  const hasAudioTagsInText = AUDIO_TAGS.some((item) => text.includes(item.tag));
  const usageCount = accountUsage.characterCount || 0;
  const usageLimit = accountUsage.characterLimit || 0;
  const usagePercent =
    usageLimit > 0 ? Math.min(100, Math.round((usageCount / usageLimit) * 100)) : 0;
  const remainingCharacters =
    usageLimit > 0 ? Math.max(0, usageLimit - usageCount) : null;
  const isLimitReached = usageLimit > 0 && usageCount >= usageLimit;
  const parsedDialogue = isMultiSpeaker ? parseMultiSpeakerText(text) : null;
  const requiredTextCharacters = isMultiSpeaker
    ? parsedDialogue && !parsedDialogue.error
      ? parsedDialogue.turns.reduce((total, turn) => total + turn.text.trim().length, 0)
      : 0
    : text.trim().length;
  const isTextTooLong =
    usageLimit > 0 &&
    !isLimitReached &&
    requiredTextCharacters > 0 &&
    remainingCharacters !== null &&
    requiredTextCharacters > remainingCharacters;
  const isGenerationBlocked = isLimitReached || isTextTooLong;

  useEffect(() => {
    onLimitBlockedChange?.(isGenerationBlocked);
  }, [isGenerationBlocked, onLimitBlockedChange]);

  const handleSynthesize = useCallback(async () => {
    if (loading) return;

    let endpoint = `${SERVER_URL}/elevenlabs/synthesize`;
    let requestBody;
    let requiredCharacters = 0;

    if (isMultiSpeaker) {
      const { turns, error } = parseMultiSpeakerText(text);
      if (error) {
        setSynthesisError(error);
        return;
      }
      if (!speakerVoices?.speaker_1 || !speakerVoices?.speaker_2) {
        setSynthesisError("Assegna una voce a speaker_1 e a speaker_2 nel selettore.");
        return;
      }
      if (speakerVoices.speaker_1 === speakerVoices.speaker_2) {
        setSynthesisError("Assegna una voce diversa a ciascuno speaker.");
        return;
      }

      requiredCharacters = turns.reduce(
        (total, turn) => total + turn.text.trim().length,
        0
      );
      endpoint = `${SERVER_URL}/elevenlabs/dialogue`;
      requestBody = {
        inputs: turns.map((turn) => ({
          text: turn.text.trim(),
          voiceId:
            turn.speaker === "speaker1"
              ? speakerVoices.speaker_1
              : speakerVoices.speaker_2,
        })),
        modelId: activeModelId,
        outputFormat: "wav",
        voiceSettings: {
          stability,
          similarity: similarityBoost,
        },
      };
    } else {
      if (!voice?.voiceId) {
        setSynthesisError("Seleziona una voce ElevenLabs prima di generare l'audio.");
        return;
      }

      if (!text.trim()) {
        setSynthesisError("Inserisci il testo dello spot prima di generare l'audio.");
        return;
      }

      requiredCharacters = text.trim().length;
      requestBody = {
        text,
        voiceId: voice.voiceId,
        modelId,
        outputFormat: "wav",
        voiceSettings: {
          stability,
          similarity_boost: similarityBoost,
          style,
          use_speaker_boost: useSpeakerBoost,
          speed,
        },
      };
    }

    const currentCount = Number(accountUsage.characterCount) || 0;
    const currentLimit = Number(accountUsage.characterLimit) || 0;
    if (currentLimit > 0 && currentCount >= currentLimit) {
      setSynthesisError(
        `Limite caratteri ElevenLabs raggiunto (${formatNumber(currentCount)} / ${formatNumber(currentLimit)}). Le generazioni sono sospese fino al rinnovo del piano.`
      );
      return;
    }
    if (currentLimit > 0 && currentCount + requiredCharacters > currentLimit) {
      const remaining = Math.max(0, currentLimit - currentCount);
      setSynthesisError(
        `Servono ${formatNumber(requiredCharacters)} caratteri, ma ne restano solo ${formatNumber(remaining)} nel piano ElevenLabs. Riduci il testo oppure aspetta il rinnovo.`
      );
      return;
    }

    try {
      setLoading(true);
      setSynthesisError("");

      const response = await axios.post(endpoint, requestBody);

      if (response.data?.audioContent) {
        const mimeType = response.data.mimeType || "audio/mpeg";
        const newAudioSrc = `data:${mimeType};base64,${response.data.audioContent}`;

        setAudioSrc(newAudioSrc);
        onCreate({
          id: Date.now(),
          audioSrc: newAudioSrc,
          model: "ElevenLabs",
          audioName: "Untitled",
        });
        loadAccountUsage();
      } else {
        setSynthesisError("Il servizio non ha restituito un audio.");
      }
    } catch (err) {
      console.error(
        "Errore richiesta ElevenLabs:",
        err.response?.data?.error || err.message,
        err.response?.data
      );
      setSynthesisError(
        err.response?.data?.error || "Errore durante la sintesi. Riprova."
      );
      if (err.response?.status === 402) loadAccountUsage();
    } finally {
      setLoading(false);
    }
  }, [
    accountUsage,
    activeModelId,
    isMultiSpeaker,
    loadAccountUsage,
    loading,
    modelId,
    onCreate,
    similarityBoost,
    speakerVoices,
    speed,
    stability,
    style,
    text,
    useSpeakerBoost,
    voice,
  ]);

  useEffect(() => {
    if (synthesisRequest === lastSynthesisRequest.current) return;
    lastSynthesisRequest.current = synthesisRequest;
    handleSynthesize();
  }, [handleSynthesize, synthesisRequest]);

  const insertAudioTag = (tag) => {
    const textarea = spotTextareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart ?? text.length;
    const end = textarea.selectionEnd ?? text.length;
    const before = text.slice(0, start);
    const after = text.slice(end);
    const prefix = before && !/\s$/.test(before) ? " " : "";
    const suffix = after && !/^\s/.test(after) ? " " : "";
    const insertion = `${prefix}${tag}${suffix}`;
    const nextText = `${before}${insertion}${after}`;
    const caretPosition = before.length + insertion.length;

    setText(nextText);
    setAudioTagHint("");
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(caretPosition, caretPosition);
    });
  };

  const emphasizeSelection = () => {
    const textarea = spotTextareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    if (start === end) {
      setAudioTagHint(
        "Seleziona una parola o una frase nel testo, poi premi Enfasi per metterla in maiuscolo."
      );
      return;
    }

    const selected = text.slice(start, end);
    const emphasized = selected.toLocaleUpperCase("it");
    if (emphasized === selected) {
      setAudioTagHint("Il testo selezionato è già in maiuscolo.");
      return;
    }

    const nextText = `${text.slice(0, start)}${emphasized}${text.slice(end)}`;
    setText(nextText);
    setAudioTagHint("Testo selezionato enfatizzato in maiuscolo.");
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(start, start + emphasized.length);
    });
  };

  const appendSpeakerTurn = (speakerNumber) => {
    const nextText = `${text}${text && !text.endsWith("\n") ? "\n" : ""}speaker_${speakerNumber}: `;
    setText(nextText);
    requestAnimationFrame(() => {
      const textarea = spotTextareaRef.current;
      if (!textarea) return;
      textarea.focus();
      textarea.setSelectionRange(nextText.length, nextText.length);
    });
  };

  const textPlaceholder = isMultiSpeaker
    ? "speaker_1: Ciao, benvenuti.\nspeaker_2: Grazie, è un piacere essere qui."
    : supportsAudioTags
      ? "Inserisci il testo da trasformare in uno spot... Puoi aggiungere tag come [excited] o [whisper]."
      : "Inserisci il testo da trasformare in uno spot...";

  return (
    <div className="textsection-container">
      <section className="tts-section">
        <h2 className="music-section-title">Modalità spot</h2>
        <div className="tts-panel speaker-mode-panel">
          <div className="speaker-mode-switch" role="group" aria-label="Modalità speaker">
            <button
              type="button"
              className={!isMultiSpeaker ? "selected" : ""}
              aria-pressed={!isMultiSpeaker}
              onClick={() => onSpeakerModeChange?.(false)}
            >
              <span className="speaker-mode-indicator" aria-hidden="true" />
              <span>Speaker singolo</span>
            </button>
            <button
              type="button"
              className={isMultiSpeaker ? "selected" : ""}
              aria-pressed={isMultiSpeaker}
              onClick={() => onSpeakerModeChange?.(true)}
            >
              <span className="speaker-mode-indicator" aria-hidden="true" />
              <span>Multi-Speaker</span>
            </button>
          </div>
          {isMultiSpeaker && (
            <p className="speaker-mode-description">
              Assegna due voci diverse dal selettore a sinistra. Scrivi ogni turno su una nuova riga iniziando con speaker_1: o speaker_2:. Il multi-speaker usa i modelli Eleven v4 e Eleven v3.
            </p>
          )}
        </div>
      </section>

      <section className="tts-section">
        <h2 className="music-section-title">Modello e resa vocale</h2>
        <div className="tts-panel">
          <label className="elevenlabs-field">
            <span>Modello</span>
            <select
              value={activeModelId}
              onChange={(event) => setModelId(event.target.value)}
            >
              {(isMultiSpeaker ? dialogueModelOptions : models).map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name}
                </option>
              ))}
            </select>
          </label>

          <div className="elevenlabs-settings-grid">
            <label className="elevenlabs-slider">
              <span>
                Stabilità <strong>{stability.toFixed(2)}</strong>
              </span>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={stability}
                onChange={(event) => setStability(Number(event.target.value))}
              />
            </label>
            <label className="elevenlabs-slider">
              <span>
                Similarità <strong>{similarityBoost.toFixed(2)}</strong>
              </span>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={similarityBoost}
                onChange={(event) => setSimilarityBoost(Number(event.target.value))}
              />
            </label>
            {!isMultiSpeaker && (
              <>
                <label className="elevenlabs-slider">
                  <span>
                    Stile <strong>{style.toFixed(2)}</strong>
                  </span>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={style}
                    onChange={(event) => setStyle(Number(event.target.value))}
                  />
                </label>
                <label className="elevenlabs-slider">
                  <span>
                    Velocità <strong>{speed.toFixed(2)}×</strong>
                  </span>
                  <input
                    type="range"
                    min="0.7"
                    max="1.2"
                    step="0.05"
                    value={speed}
                    onChange={(event) => setSpeed(Number(event.target.value))}
                  />
                </label>
              </>
            )}
          </div>

          {!isMultiSpeaker && (
            <label className="elevenlabs-toggle">
              <input
                type="checkbox"
                checked={useSpeakerBoost}
                onChange={(event) => setUseSpeakerBoost(event.target.checked)}
              />
              <span>Speaker boost</span>
            </label>
          )}

          {isMultiSpeaker && (
            <p className="elevenlabs-tags-hint">
              In modalità multi-speaker si applicano stabilità e similarità. Stile, velocità e speaker boost non sono supportati dal servizio dialoghi.
            </p>
          )}

          {modelsError && (
            <p className="saved-prompt-error" role="alert">{modelsError}</p>
          )}
        </div>
      </section>

      <h2 className="music-section-title">Inserimento dello spot</h2>
      <section className="tts-panel spot-input-panel">
        {supportsAudioTags && (
          <div className="elevenlabs-audio-tags">
            <div className="elevenlabs-audio-tags-head">
              <span>Audio tags ed enfasi</span>
              <button
                type="button"
                className="elevenlabs-emphasis-button"
                onClick={emphasizeSelection}
                title="Metti in maiuscolo il testo selezionato per enfatizzarlo"
              >
                Enfasi
              </button>
            </div>
            <div
              className="elevenlabs-audio-tags-list"
              role="group"
              aria-label="Tag audio ElevenLabs"
            >
              {AUDIO_TAGS.map((item) => (
                <button
                  key={item.tag}
                  type="button"
                  className="elevenlabs-tag-chip"
                  onClick={() => insertAudioTag(item.tag)}
                  title={`Inserisci ${item.tag} nel punto del cursore`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <p className="elevenlabs-tags-hint">
              I tag vengono inseriti nel punto del cursore. Valgono per Eleven v3, v4 e v4 Turbo.
            </p>
            {audioTagHint && (
              <p className="elevenlabs-tags-hint" role="status">{audioTagHint}</p>
            )}
          </div>
        )}

        <textarea
          ref={spotTextareaRef}
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="text-area"
          placeholder={textPlaceholder}
          aria-label="Testo dello spot"
        />

        {isMultiSpeaker && (
          <div className="speaker-format-tools">
            <p className="speaker-format-hint">
              Ogni speaker deve avere almeno una battuta. Usa le etichette <code>speaker_1:</code> e <code>speaker_2:</code>.
            </p>
            <div className="speaker-turn-buttons">
              {[1, 2].map((speakerNumber) => (
                <button
                  type="button"
                  className="speaker-turn-button"
                  key={speakerNumber}
                  onClick={() => appendSpeakerTurn(speakerNumber)}
                >
                  + Battuta speaker {speakerNumber}
                </button>
              ))}
            </div>
          </div>
        )}

        {!supportsAudioTags && hasAudioTagsInText && (
          <p className="elevenlabs-tags-warning" role="note">
            Il modello selezionato non gestisce i tag audio e li legge come testo.
            Scegli Eleven v3, v4 o v4 Turbo.
          </p>
        )}

        {isLimitReached && (
          <p className="elevenlabs-limit-banner blocked" role="alert">
            Limite caratteri ElevenLabs raggiunto ({formatNumber(usageCount)} / {formatNumber(usageLimit)}). Le generazioni sono sospese fino al rinnovo del piano.
          </p>
        )}
        {isTextTooLong && (
          <p className="elevenlabs-limit-banner" role="alert">
            Il testo richiede {formatNumber(requiredTextCharacters)} caratteri, ma nell'account ElevenLabs ne restano {formatNumber(remainingCharacters)}. Riduci il testo per non superare il limite.
          </p>
        )}
        {!isLimitReached && !isTextTooLong && remainingCharacters !== null && usagePercent >= 90 && (
          <p className="elevenlabs-limit-banner warning" role="note">
            Attenzione: restano solo {formatNumber(remainingCharacters)} caratteri nel piano ElevenLabs.
          </p>
        )}

        <p className="elevenlabs-character-count">
          {text.trim().length} caratteri
          {remainingCharacters !== null
            ? ` · ${formatNumber(remainingCharacters)} rimanenti nell'account`
            : ""}
          {isMultiSpeaker
            ? ` · consigliato massimo ${DIALOGUE_MAX_CHARACTERS.toLocaleString("it-IT")} totali per richiesta`
            : selectedModel?.maxCharacters
              ? ` · massimo ${selectedModel.maxCharacters.toLocaleString("it-IT")} per richiesta`
              : ""}
        </p>
      </section>

      <section className="tts-section">
        <h2 className="music-section-title">Audio Generato</h2>
        <div className="tts-panel output-panel">
          {loading ? (
            <p className="testo-generazione-in-corso">Generazione in corso...</p>
          ) : (
            <AudioPlayer audioSrc={audioSrc} showDownload={false}></AudioPlayer>
          )}
          {audioSrc && !loading ? (
            <a
              className="download-spot-button"
              href={audioSrc}
              download="spot-elevenlabs.wav"
            >
              <FontAwesomeIcon icon={faDownload} />
              Download Spot
            </a>
          ) : (
            <button type="button" className="download-spot-button" disabled>
              <FontAwesomeIcon icon={faDownload} />
              Download Spot
            </button>
          )}
          {synthesisError && (
            <p className="synthesis-error" role="alert">{synthesisError}</p>
          )}
        </div>
      </section>
    </div>
  );
}

export default TextsectionElevenLabs;
