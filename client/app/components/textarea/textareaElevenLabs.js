import React, { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import "./textarea.css";
import "./elevenLabsTts.css";
import AudioPlayer from "../audioplayer/AudioPlayer";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faDownload } from "@fortawesome/free-solid-svg-icons";

const SERVER_URL = process.env.NEXT_PUBLIC_APP_ENDPOINT;

const FALLBACK_MODELS = [
  { id: "eleven_multilingual_v2", name: "Eleven Multilingual v2", maxCharacters: 10000 },
  { id: "eleven_turbo_v2_5", name: "Eleven Turbo v2.5", maxCharacters: 40000 },
  { id: "eleven_flash_v2_5", name: "Eleven Flash v2.5", maxCharacters: 40000 },
];

function TextsectionElevenLabs({ voice, onCreate, synthesisRequest }) {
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
  const lastSynthesisRequest = useRef(synthesisRequest);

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

  const handleSynthesize = useCallback(async () => {
    if (loading) return;

    if (!voice?.voiceId) {
      setSynthesisError("Seleziona una voce ElevenLabs prima di generare l'audio.");
      return;
    }

    if (!text.trim()) {
      setSynthesisError("Inserisci il testo dello spot prima di generare l'audio.");
      return;
    }

    try {
      setLoading(true);
      setSynthesisError("");

      const response = await axios.post(`${SERVER_URL}/elevenlabs/synthesize`, {
        text,
        voiceId: voice.voiceId,
        modelId,
        voiceSettings: {
          stability,
          similarity_boost: similarityBoost,
          style,
          use_speaker_boost: useSpeakerBoost,
          speed,
        },
      });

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
    } finally {
      setLoading(false);
    }
  }, [
    loading,
    modelId,
    onCreate,
    similarityBoost,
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

  const selectedModel = models.find((model) => model.id === modelId);

  return (
    <div className="textsection-container">
      <section className="tts-section">
        <h2 className="music-section-title">Modello e resa vocale</h2>
        <div className="tts-panel">
          <label className="elevenlabs-field">
            <span>Modello</span>
            <select value={modelId} onChange={(event) => setModelId(event.target.value)}>
              {models.map((model) => (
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
          </div>

          <label className="elevenlabs-toggle">
            <input
              type="checkbox"
              checked={useSpeakerBoost}
              onChange={(event) => setUseSpeakerBoost(event.target.checked)}
            />
            <span>Speaker boost</span>
          </label>

          {modelsError && (
            <p className="saved-prompt-error" role="alert">{modelsError}</p>
          )}
        </div>
      </section>

      <h2 className="music-section-title">Inserimento dello spot</h2>
      <section className="tts-panel spot-input-panel">
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="text-area"
          placeholder="Inserisci il testo da trasformare in uno spot..."
          aria-label="Testo dello spot"
        />
        <p className="elevenlabs-character-count">
          {text.trim().length} caratteri
          {selectedModel?.maxCharacters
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
              download="spot-elevenlabs.mp3"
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
