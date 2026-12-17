"use client";
import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import PrivateRoute from "../hooks/PrivateRoute";
import Navbar from "../components/navbar/navbar";
import "./limitiAccount.css";

const SERVER_URL = process.env.NEXT_PUBLIC_APP_ENDPOINT;

const PERIOD_LABELS = {
  annual_period: "Annuale",
  monthly_period: "Mensile",
  weekly_period: "Settimanale",
  daily_period: "Giornaliero",
};

function formatNumber(value) {
  return (Number(value) || 0).toLocaleString("it-IT");
}

function formatPeriod(value) {
  return PERIOD_LABELS[value] || value || "-";
}

function formatUnixDate(unix) {
  const value = Number(unix);
  if (!Number.isFinite(value) || value <= 0) return "";
  return new Date(value * 1000).toLocaleDateString("it-IT", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

const EMPTY_USAGE = {
  loading: true,
  error: "",
  tier: "",
  status: "",
  characterCount: 0,
  characterLimit: 0,
  characterRefreshPeriod: "",
  nextCharacterCountResetUnix: null,
  voiceSlotsUsed: 0,
  voiceLimit: 0,
  professionalVoiceSlotsUsed: 0,
  professionalVoiceLimit: 0,
  voiceAddEditCounter: 0,
  maxVoiceAddEdits: 0,
  canExtendCharacterLimit: false,
  maxCharacterLimitExtension: 0,
  canExtendVoiceLimit: false,
  canUseInstantVoiceCloning: false,
  canUseProfessionalVoiceCloning: false,
  currentOverage: 0,
  currency: "",
  billingPeriod: "",
};

function LimitiAccountPage() {
  const [accountUsage, setAccountUsage] = useState(EMPTY_USAGE);

  const loadAccountUsage = useCallback(async () => {
    setAccountUsage((previous) => ({ ...previous, loading: true, error: "" }));
    try {
      const response = await axios.get(`${SERVER_URL}/elevenlabs/subscription`);
      setAccountUsage({
        loading: false,
        error: "",
        tier: response.data?.tier || "",
        status: response.data?.status || "",
        characterCount: Number(response.data?.characterCount) || 0,
        characterLimit: Number(response.data?.characterLimit) || 0,
        characterRefreshPeriod: response.data?.characterRefreshPeriod || "",
        nextCharacterCountResetUnix: response.data?.nextCharacterCountResetUnix || null,
        voiceSlotsUsed: Number(response.data?.voiceSlotsUsed) || 0,
        voiceLimit: Number(response.data?.voiceLimit) || 0,
        professionalVoiceSlotsUsed: Number(response.data?.professionalVoiceSlotsUsed) || 0,
        professionalVoiceLimit: Number(response.data?.professionalVoiceLimit) || 0,
        voiceAddEditCounter: Number(response.data?.voiceAddEditCounter) || 0,
        maxVoiceAddEdits: Number(response.data?.maxVoiceAddEdits) || 0,
        canExtendCharacterLimit: Boolean(response.data?.canExtendCharacterLimit),
        maxCharacterLimitExtension: Number(response.data?.maxCharacterLimitExtension) || 0,
        canExtendVoiceLimit: Boolean(response.data?.canExtendVoiceLimit),
        canUseInstantVoiceCloning: Boolean(response.data?.canUseInstantVoiceCloning),
        canUseProfessionalVoiceCloning: Boolean(response.data?.canUseProfessionalVoiceCloning),
        currentOverage: Number(response.data?.currentOverage) || 0,
        currency: response.data?.currency || "",
        billingPeriod: response.data?.billingPeriod || "",
      });
    } catch (err) {
      console.error("Errore caricamento limiti account ElevenLabs:", err);
      setAccountUsage((previous) => ({
        ...previous,
        loading: false,
        error: err.response?.data?.error || "Impossibile caricare i limiti dell'account ElevenLabs.",
      }));
    }
  }, []);

  useEffect(() => {
    loadAccountUsage();
  }, [loadAccountUsage]);

  const usageLimit = accountUsage.characterLimit || 0;
  const usageCount = accountUsage.characterCount || 0;
  const usagePercent =
    usageLimit > 0 ? Math.min(100, Math.round((usageCount / usageLimit) * 100)) : 0;
  const remainingCharacters = Math.max(0, usageLimit - usageCount);
  const voiceSlotsUsed = accountUsage.voiceSlotsUsed || 0;
  const voiceLimit = accountUsage.voiceLimit || 0;
  const voiceUsagePercent =
    voiceLimit > 0 ? Math.min(100, Math.round((voiceSlotsUsed / voiceLimit) * 100)) : 0;
  const remainingVoiceSlots = Math.max(0, voiceLimit - voiceSlotsUsed);
  const professionalUsed = accountUsage.professionalVoiceSlotsUsed || 0;
  const professionalLimit = accountUsage.professionalVoiceLimit || 0;
  const professionalPercent =
    professionalLimit > 0
      ? Math.min(100, Math.round((professionalUsed / professionalLimit) * 100))
      : 0;
  const editCounter = accountUsage.voiceAddEditCounter || 0;
  const editLimit = accountUsage.maxVoiceAddEdits || 0;
  const editPercent =
    editLimit > 0 ? Math.min(100, Math.round((editCounter / editLimit) * 100)) : 0;
  const resetDate = formatUnixDate(accountUsage.nextCharacterCountResetUnix);
  const overageLabel =
    accountUsage.currentOverage > 0
      ? `${accountUsage.currentOverage.toLocaleString("it-IT", {
          minimumFractionDigits: 2,
        })} ${String(accountUsage.currency || "usd").toUpperCase()}`
      : "Nessuno";

  return (
    <PrivateRoute>
      <div className="limits-page">
        <Navbar page="Limiti account" />
        <main className="limits-content">
          <div className="limits-page-header">
            <div>
              <h1>Limiti account ElevenLabs</h1>
              <p className="limits-page-subtitle">
                Utilizzo e limiti del piano collegato alla chiave API.
              </p>
            </div>
            <button
              type="button"
              className="limits-refresh-button"
              onClick={loadAccountUsage}
              disabled={accountUsage.loading}
            >
              {accountUsage.loading ? "Aggiornamento..." : "Aggiorna"}
            </button>
          </div>

          {accountUsage.loading && !accountUsage.tier ? (
            <div className="limits-panel">
              <p className="limits-message">Caricamento limiti account...</p>
            </div>
          ) : accountUsage.error ? (
            <div className="limits-panel">
              <p className="limits-error" role="alert">{accountUsage.error}</p>
            </div>
          ) : (
            <div className="limits-panel">
              <div className="limits-plan-row">
                <span>Piano</span>
                <strong>
                  {accountUsage.tier || "-"}
                  {accountUsage.status
                    ? ` · ${accountUsage.status === "active" ? "attivo" : accountUsage.status}`
                    : ""}
                </strong>
              </div>

              <div className="limits-cards">
                <div className="limits-card">
                  <div className="limits-card-head">
                    <span>Caratteri</span>
                    <strong>
                      {formatNumber(usageCount)} / {formatNumber(usageLimit)}
                    </strong>
                  </div>
                  <div
                    className="limits-bar"
                    role="progressbar"
                    aria-label="Caratteri ElevenLabs utilizzati"
                    aria-valuemin={0}
                    aria-valuemax={usageLimit}
                    aria-valuenow={usageCount}
                  >
                    <span
                      className={usagePercent >= 90 ? "limits-bar-fill high" : "limits-bar-fill"}
                      style={{ width: `${usagePercent}%` }}
                    />
                  </div>
                  <span className="limits-card-meta">
                    {formatNumber(remainingCharacters)} caratteri rimanenti
                    {resetDate ? ` · si rinnova il ${resetDate}` : ""}
                    {accountUsage.characterRefreshPeriod
                      ? ` (${formatPeriod(accountUsage.characterRefreshPeriod).toLowerCase()})`
                      : ""}
                  </span>
                </div>

                <div className="limits-card">
                  <div className="limits-card-head">
                    <span>Voci aggiunte o clonate</span>
                    <strong>
                      {formatNumber(voiceSlotsUsed)} / {formatNumber(voiceLimit)}
                    </strong>
                  </div>
                  <div
                    className="limits-bar"
                    role="progressbar"
                    aria-label="Slot voce ElevenLabs utilizzati"
                    aria-valuemin={0}
                    aria-valuemax={voiceLimit}
                    aria-valuenow={voiceSlotsUsed}
                  >
                    <span
                      className="limits-bar-fill"
                      style={{ width: `${voiceUsagePercent}%` }}
                    />
                  </div>
                  <span className="limits-card-meta">
                    {voiceLimit > 0
                      ? `${formatNumber(remainingVoiceSlots)} slot voce disponibili`
                      : "Nessuno slot voce disponibile"}
                  </span>
                </div>

                <div className="limits-card">
                  <div className="limits-card-head">
                    <span>Voci professionali</span>
                    <strong>
                      {formatNumber(professionalUsed)} / {formatNumber(professionalLimit)}
                    </strong>
                  </div>
                  <div
                    className="limits-bar"
                    role="progressbar"
                    aria-label="Voci professionali ElevenLabs utilizzate"
                    aria-valuemin={0}
                    aria-valuemax={professionalLimit}
                    aria-valuenow={professionalUsed}
                  >
                    <span
                      className="limits-bar-fill"
                      style={{ width: `${professionalPercent}%` }}
                    />
                  </div>
                  <span className="limits-card-meta">
                    {professionalLimit > 0
                      ? `${formatNumber(Math.max(0, professionalLimit - professionalUsed))} slot professionali disponibili`
                      : "Non incluse nel piano"}
                  </span>
                </div>

                <div className="limits-card">
                  <div className="limits-card-head">
                    <span>Modifiche voce</span>
                    <strong>
                      {formatNumber(editCounter)} / {formatNumber(editLimit)}
                    </strong>
                  </div>
                  <div
                    className="limits-bar"
                    role="progressbar"
                    aria-label="Modifiche voce ElevenLabs utilizzate"
                    aria-valuemin={0}
                    aria-valuemax={editLimit}
                    aria-valuenow={editCounter}
                  >
                    <span
                      className="limits-bar-fill"
                      style={{ width: `${editPercent}%` }}
                    />
                  </div>
                  <span className="limits-card-meta">
                    {editLimit > 0
                      ? `${formatNumber(Math.max(0, editLimit - editCounter))} modifiche voce rimanenti`
                      : "Nessuna modifica voce disponibile"}
                  </span>
                </div>
              </div>

              <dl className="limits-details">
                <div>
                  <dt>Clonazione istantanea</dt>
                  <dd>{accountUsage.canUseInstantVoiceCloning ? "Consentita" : "Non consentita"}</dd>
                </div>
                <div>
                  <dt>Clonazione professionale</dt>
                  <dd>{accountUsage.canUseProfessionalVoiceCloning ? "Consentita" : "Non consentita"}</dd>
                </div>
                <div>
                  <dt>Estensione caratteri</dt>
                  <dd>
                    {accountUsage.canExtendCharacterLimit
                      ? `Consentita${accountUsage.maxCharacterLimitExtension > 0 ? ` · max +${formatNumber(accountUsage.maxCharacterLimitExtension)}` : ""}`
                      : "Non consentita"}
                  </dd>
                </div>
                <div>
                  <dt>Estensione voci</dt>
                  <dd>{accountUsage.canExtendVoiceLimit ? "Consentita" : "Non consentita"}</dd>
                </div>
                <div>
                  <dt>Rinnovo caratteri</dt>
                  <dd>{formatPeriod(accountUsage.characterRefreshPeriod)}</dd>
                </div>
                <div>
                  <dt>Fatturazione</dt>
                  <dd>{formatPeriod(accountUsage.billingPeriod)}</dd>
                </div>
                <div>
                  <dt>Sovraccarico attuale</dt>
                  <dd>{overageLabel}</dd>
                </div>
              </dl>

              <div className="limits-notes">
                <h2>Note sui limiti</h2>
                <ul>
                  <li>
                    <strong>Piano e stato:</strong> piano ElevenLabs collegato alla chiave API; "attivo" significa che l'abbonamento è regolare.
                  </li>
                  <li>
                    <strong>Caratteri:</strong> testo disponibile per la sintesi. Ogni carattere inviato a ElevenLabs ne consuma uno. I caratteri avanzati si rinnovano alla data indicata.
                  </li>
                  <li>
                    <strong>Voci aggiunte o clonate:</strong> slot voce occupati da voci clonate o aggiunte dalla Libreria, rispetto al massimo del piano. Per aggiungere o clonare una voce serve uno slot libero.
                  </li>
                  <li>
                    <strong>Voci professionali:</strong> voci con clonazione professionale (PVC), diverse dalle voci normali. Il limite è separato; con 0 non sono incluse nel piano.
                  </li>
                  <li>
                    <strong>Modifiche voce:</strong> operazioni mensili di creazione o modifica voce su ElevenLabs (per esempio una clonazione). Non conta i caratteri e non conta le modifiche salvate solo nel database dell'app (nome, descrizione, immagine).
                  </li>
                  <li>
                    <strong>Clonazione istantanea:</strong> se il piano permette di creare una voce da alcuni campioni audio.
                  </li>
                  <li>
                    <strong>Clonazione professionale:</strong> se il piano permette di creare voci professionali con addestramento avanzato.
                  </li>
                  <li>
                    <strong>Estensione caratteri e voci:</strong> se il piano permette di aumentare il limite pagando di più. "Non consentita" significa che il limite resta fisso.
                  </li>
                  <li>
                    <strong>Rinnovo caratteri:</strong> ogni quanto tornano i caratteri mensili del piano.
                  </li>
                  <li>
                    <strong>Fatturazione:</strong> frequenza di pagamento del piano (annuale o mensile), non i caratteri.
                  </li>
                  <li>
                    <strong>Sovraccarico attuale:</strong> costo extra accumulato oltre il limite incluso. "Nessuno" significa che non stai spendendo extra.
                  </li>
                </ul>
              </div>
            </div>
          )}
        </main>
      </div>
    </PrivateRoute>
  );
}

export default LimitiAccountPage;
