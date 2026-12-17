"use client";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { Databases, ID, Query, Storage, Permission, Role } from "appwrite";
import { account, client } from "../../appwrite/appwrite";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faPlay } from "@fortawesome/free-solid-svg-icons/faPlay";
import { faPause } from "@fortawesome/free-solid-svg-icons/faPause";
import { faCamera } from "@fortawesome/free-solid-svg-icons/faCamera";
import { faTrash } from "@fortawesome/free-solid-svg-icons/faTrash";
import { faAngleDown } from "@fortawesome/free-solid-svg-icons/faAngleDown";
import { faAngleUp } from "@fortawesome/free-solid-svg-icons/faAngleUp";
import "./voiceselector.css";
import "./elevenLabsVoiceSelector.css";

const SERVER_URL = process.env.NEXT_PUBLIC_APP_ENDPOINT;
const VOICES_DATABASE_ID = process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID;
const VOICES_COLLECTION_ID = process.env.NEXT_PUBLIC_VOCI_COLLECTION_ID;
const PROFILE_IMAGE_BUCKET_ID = "immagini_profilo";
const EMPTY_VOICE_META = { vocePersonalizzata: "", descrizione_voce: "" };
const LANGUAGE_ALIASES = {
  italiano: "it",
  italiana: "it",
  inglese: "en",
  english: "en",
  spagnolo: "es",
  spagnola: "es",
  francese: "fr",
  tedesco: "de",
  portoghese: "pt",
  giapponese: "ja",
  cinese: "zh",
  coreano: "ko",
  arabo: "ar",
  hindi: "hi",
  russo: "ru",
  polacco: "pl",
  olandese: "nl",
  turco: "tr",
  svedese: "sv",
  danese: "da",
  norvegese: "no",
  finlandese: "fi",
  greco: "el",
  ceco: "cs",
  rumeno: "ro",
  ungherese: "hu",
  ucraino: "uk",
  indonesiano: "id",
  malese: "ms",
  thailandese: "th",
  vietnamita: "vi",
  ebraico: "he",
  catalano: "ca",
  bulgaro: "bg",
  croato: "hr",
  slovacco: "sk",
  sloveno: "sl",
};

function formatUseCase(useCase) {
  return useCase ? useCase.replace(/_/g, " ") : "";
}

function getCategoryLabel(category) {
  switch ((category || "").toLowerCase()) {
    case "premade":
      return "predefinita";
    case "professional":
      return "professionale";
    case "cloned":
      return "clonata";
    case "generated":
      return "generata";
    default:
      return category || "standard";
  }
}

function resolveLanguageFilter(rawQuery) {
  const value = rawQuery.trim().toLocaleLowerCase("it");
  if (!value) return { search: "", language: "" };
  if (/^[a-z]{2}$/.test(value)) return { search: "", language: value };
  if (LANGUAGE_ALIASES[value]) return { search: "", language: LANGUAGE_ALIASES[value] };
  return { search: rawQuery.trim(), language: "" };
}

function getLanguageLabel(code) {
  if (!code) return "";
  try {
    return new Intl.DisplayNames(["it"], { type: "language" }).of(code) || code.toUpperCase();
  } catch (error) {
    return code.toUpperCase();
  }
}

function isProfileImageForVoice(file, voiceId) {
  return (
    file.mimeType?.startsWith("image/") &&
    (file.name === voiceId || file.name.startsWith(`${voiceId}.`))
  );
}

const CLONE_MAX_FILE_BYTES = 10 * 1024 * 1024;
const CLONE_MAX_FILES = 25;
const CLONE_AUDIO_EXTENSIONS = /\.(mp3|wav|m4a|ogg|flac|aac|webm|opus|aiff?|wma)$/i;

function formatFileSize(bytes) {
  const value = Number(bytes) || 0;
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(value / 1024))} KB`;
}

export function ElevenLabsVoiceSelector({
  onVoiceChange,
  selectedVoiceId,
  speakerMode = "single",
  speakerVoices = {},
  onSpeakerVoiceChange,
}) {
  const [tab, setTab] = useState("mine");
  const [voices, setVoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");

  const [libraryVoices, setLibraryVoices] = useState([]);
  const [libraryQuery, setLibraryQuery] = useState("");
  const [libraryPage, setLibraryPage] = useState(0);
  const [libraryLanguage, setLibraryLanguage] = useState("");
  const [libraryHasMore, setLibraryHasMore] = useState(false);
  const [libraryTotal, setLibraryTotal] = useState(0);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [libraryError, setLibraryError] = useState("");
  const [libraryMessage, setLibraryMessage] = useState("");
  const [addingVoiceId, setAddingVoiceId] = useState(null);

  const [plan, setPlan] = useState({ loading: true, isFree: false, tier: "", error: "" });

  const [voiceMeta, setVoiceMeta] = useState({});
  const [metaError, setMetaError] = useState("");
  const [profileImageFiles, setProfileImageFiles] = useState([]);
  const [failedProfileImageIds, setFailedProfileImageIds] = useState({});
  const [profileImageError, setProfileImageError] = useState("");
  const [uploadingVoiceId, setUploadingVoiceId] = useState(null);
  const [expandedVoiceId, setExpandedVoiceId] = useState(null);
  const [removingVoiceId, setRemovingVoiceId] = useState(null);
  const [voiceRemoveError, setVoiceRemoveError] = useState("");

  const [cloneName, setCloneName] = useState("");
  const [cloneDescription, setCloneDescription] = useState("");
  const [cloneFiles, setCloneFiles] = useState([]);
  const [cloneRemoveNoise, setCloneRemoveNoise] = useState(false);
  const [cloneError, setCloneError] = useState("");
  const [cloneMessage, setCloneMessage] = useState("");
  const [isCloning, setIsCloning] = useState(false);

  const [playingVoiceId, setPlayingVoiceId] = useState(null);
  const [previewNotes, setPreviewNotes] = useState({});
  const audioRefs = useRef({});
  const fallbackPreviewRef = useRef({});
  const libraryAbortRef = useRef(null);
  const databases = useRef(new Databases(client));
  const storage = useRef(new Storage(client));
  const profileImageInputRefs = useRef({});

  const isMultiSpeaker = speakerMode === "multi";

  useEffect(() => {
    if (isMultiSpeaker) setTab("mine");
  }, [isMultiSpeaker]);

  const fetchMyVoices = useCallback(async (signal) => {
    const response = await axios.get(`${SERVER_URL}/elevenlabs/voices`, { signal });
    const list = Array.isArray(response.data?.voices) ? response.data.voices : [];
    setVoices(list);
    return list;
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    const load = async () => {
      try {
        setLoading(true);
        setError("");
        await fetchMyVoices(controller.signal);
      } catch (err) {
        if (axios.isCancel(err)) return;
        console.error("Errore caricamento voci ElevenLabs:", err);
        const status = err.response?.status;
        setError(
          err.response?.data?.error ||
            (status === 404
              ? "Il backend non espone /elevenlabs/voices (404): riavvia il server Express con npm start."
              : status
                ? `Errore ${status} dal backend delle voci ElevenLabs.`
                : "Impossibile contattare il backend delle voci ElevenLabs.")
        );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    load();

    return () => {
      controller.abort();
      libraryAbortRef.current?.abort();
      Object.values(audioRefs.current).forEach((audio) => {
        if (audio) {
          audio.pause();
          audio.src = "";
        }
      });
    };
  }, [fetchMyVoices]);

  useEffect(() => {
    let cancelled = false;

    const loadPlan = async () => {
      try {
        const response = await axios.get(`${SERVER_URL}/elevenlabs/subscription`);
        if (cancelled) return;
        setPlan({
          loading: false,
          isFree: Boolean(response.data?.isFree),
          tier: response.data?.tier || "",
          error: "",
        });
      } catch (err) {
        if (cancelled) return;
        console.error("Errore caricamento piano ElevenLabs:", err);
        setPlan({
          loading: false,
          isFree: false,
          tier: "",
          error: err.response?.data?.error || "Impossibile verificare il piano ElevenLabs.",
        });
      }
    };

    loadPlan();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const loadVoiceMeta = async () => {
      if (!VOICES_DATABASE_ID || !VOICES_COLLECTION_ID) {
        setMetaError("La collection delle voci non è configurata.");
        return;
      }

      try {
        const documents = [];
        let offset = 0;
        let page;

        do {
          page = await databases.current.listDocuments(
            VOICES_DATABASE_ID,
            VOICES_COLLECTION_ID,
            [Query.limit(100), Query.offset(offset)]
          );
          documents.push(...page.documents);
          offset += page.documents.length;
        } while (page.documents.length === 100);

        if (cancelled) return;

        const metaMap = {};
        documents.forEach((document) => {
          if (!document.voceOriginale) return;
          metaMap[document.voceOriginale] = {
            vocePersonalizzata: document.vocePersonalizzata || "",
            descrizione_voce: document.descrizione_voce || "",
          };
        });
        setVoiceMeta(metaMap);
        setMetaError("");
      } catch (err) {
        if (cancelled) return;
        console.error("Errore caricamento metadati voci ElevenLabs:", err);
        setMetaError("Impossibile caricare nomi e descrizioni salvati.");
      }
    };

    loadVoiceMeta();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const loadProfileImages = async () => {
      try {
        const files = [];
        let offset = 0;
        let page;

        do {
          page = await storage.current.listFiles({
            bucketId: PROFILE_IMAGE_BUCKET_ID,
            queries: [Query.limit(100), Query.offset(offset)],
          });
          files.push(...page.files);
          offset += page.files.length;
        } while (page.files.length === 100);

        if (!cancelled) setProfileImageFiles(files);
      } catch (err) {
        if (cancelled) return;
        console.error("Errore caricamento immagini profilo:", err);
        setProfileImageError("Impossibile caricare le immagini profilo.");
      }
    };

    loadProfileImages();

    return () => {
      cancelled = true;
    };
  }, []);

  const loadLibrary = useCallback(async (searchValue, languageValue, page, append) => {
    libraryAbortRef.current?.abort();
    const controller = new AbortController();
    libraryAbortRef.current = controller;

    try {
      if (append) {
        setLoadingMore(true);
      } else {
        setLibraryLoading(true);
        setLibraryVoices([]);
      }
      setLibraryError("");

      const response = await axios.get(`${SERVER_URL}/elevenlabs/library`, {
        params: {
          page,
          ...(searchValue ? { search: searchValue } : {}),
          ...(languageValue ? { language: languageValue } : {}),
        },
        signal: controller.signal,
      });

      const incoming = Array.isArray(response.data?.voices) ? response.data.voices : [];

      setLibraryVoices((previous) => {
        if (!append) return incoming;
        const seen = new Set(previous.map((voice) => voice.voiceId));
        return [...previous, ...incoming.filter((voice) => !seen.has(voice.voiceId))];
      });
      setLibraryPage(page);
      setLibraryLanguage(response.data?.language || languageValue || "");
      setLibraryHasMore(Boolean(response.data?.hasMore));
      setLibraryTotal(Number(response.data?.totalCount) || 0);
    } catch (err) {
      if (axios.isCancel(err)) return;
      console.error("Errore caricamento libreria ElevenLabs:", err);
      const status = err.response?.status;
      setLibraryError(
        err.response?.data?.error ||
          (status === 404
            ? "Il backend non espone /elevenlabs/library (404): riavvia il server Express con npm start."
            : status
              ? `Errore ${status} dalla libreria ElevenLabs.`
              : "Impossibile contattare il backend della libreria ElevenLabs.")
      );
    } finally {
      if (!controller.signal.aborted) {
        setLibraryLoading(false);
        setLoadingMore(false);
      }
    }
  }, []);

  useEffect(() => {
    if (tab !== "library") return;

    const timeout = setTimeout(() => {
      const { search, language } = resolveLanguageFilter(libraryQuery);
      loadLibrary(search, language, 0, false);
    }, 350);

    return () => clearTimeout(timeout);
  }, [tab, libraryQuery, loadLibrary]);

  const getDisplayName = useCallback(
    (voice) => (voiceMeta[voice.voiceId]?.vocePersonalizzata || "").trim() || voice.name,
    [voiceMeta]
  );

  const filteredVoices = useMemo(() => {
    const term = searchTerm.trim().toLocaleLowerCase("it");
    if (!term) return voices;

    return voices.filter((voice) => {
      const meta = voiceMeta[voice.voiceId] || EMPTY_VOICE_META;
      return [
        voice.name,
        voice.description,
        voice.category,
        meta.vocePersonalizzata,
        meta.descrizione_voce,
      ]
        .filter(Boolean)
        .some((value) => value.toLocaleLowerCase("it").includes(term));
    });
  }, [searchTerm, voices, voiceMeta]);

  const ownedVoiceIds = useMemo(
    () => new Set(voices.map((voice) => voice.voiceId)),
    [voices]
  );

  const clonedVoices = useMemo(
    () => voices.filter((voice) => voice.category === "cloned"),
    [voices]
  );

  const handleSelect = useCallback(
    (voice) => {
      const isSelected = selectedVoiceId === voice.voiceId;
      onVoiceChange?.(
        isSelected ? null : { voiceId: voice.voiceId, name: getDisplayName(voice) }
      );
    },
    [getDisplayName, onVoiceChange, selectedVoiceId]
  );

  const handlePreview = useCallback(
    (voiceId) => {
      const audio = audioRefs.current[voiceId];
      if (!audio) return;

      if (playingVoiceId === voiceId) {
        audio.pause();
        setPlayingVoiceId(null);
        return;
      }

      Object.values(audioRefs.current).forEach((audioEl) => {
        if (audioEl) audioEl.pause();
      });
      audio.currentTime = 0;
      audio.play().catch(() => setPlayingVoiceId(null));
      setPlayingVoiceId(voiceId);
    },
    [playingVoiceId]
  );

  const handlePreviewError = useCallback((voice, isLibrary) => {
    setPlayingVoiceId((current) => (current === voice.voiceId ? null : current));

    const audio = audioRefs.current[voice.voiceId];
    if (isLibrary || !audio || !voice.previewUrl || fallbackPreviewRef.current[voice.voiceId]) {
      if (!isLibrary) {
        setPreviewNotes((previous) => ({
          ...previous,
          [voice.voiceId]: "Anteprima in italiano non disponibile per questa voce.",
        }));
      }
      return;
    }

    fallbackPreviewRef.current[voice.voiceId] = true;
    audio.src = voice.previewUrl;
    audio
      .play()
      .then(() => setPlayingVoiceId(voice.voiceId))
      .catch(() => setPlayingVoiceId(null));
    setPreviewNotes((previous) => ({
      ...previous,
      [voice.voiceId]:
        "Anteprima ufficiale ElevenLabs: l'anteprima in italiano non è disponibile in questo momento.",
    }));
  }, []);

  const toggleVoiceInfo = useCallback(
    (event, voice) => {
      event.stopPropagation();

      if (isMultiSpeaker) {
        setExpandedVoiceId((current) => (current === voice.voiceId ? null : voice.voiceId));
        return;
      }

      if (selectedVoiceId !== voice.voiceId) {
        onVoiceChange?.({ voiceId: voice.voiceId, name: getDisplayName(voice) });
        setExpandedVoiceId(voice.voiceId);
        return;
      }

      setExpandedVoiceId((current) => (current === voice.voiceId ? null : voice.voiceId));
    },
    [getDisplayName, isMultiSpeaker, onVoiceChange, selectedVoiceId]
  );

  const handleRemoveVoice = useCallback(
    async (voice) => {
      const displayName = getDisplayName(voice);
      const confirmed = window.confirm(
        `Rimuovere "${displayName}" dal tuo account ElevenLabs?\n\nLa voce verrà eliminata dalla tua collezione.`
      );
      if (!confirmed) return;

      try {
        setRemovingVoiceId(voice.voiceId);
        setVoiceRemoveError("");

        await axios.delete(
          `${SERVER_URL}/elevenlabs/voices/${encodeURIComponent(voice.voiceId)}`
        );

        setVoices((previous) =>
          previous.filter((item) => item.voiceId !== voice.voiceId)
        );
        setPreviewNotes((previous) => {
          const next = { ...previous };
          delete next[voice.voiceId];
          return next;
        });
        delete fallbackPreviewRef.current[voice.voiceId];

        if (selectedVoiceId === voice.voiceId) onVoiceChange?.(null);
        if (isMultiSpeaker) {
          if (speakerVoices.speaker_1 === voice.voiceId) {
            onSpeakerVoiceChange?.("speaker_1", voice.voiceId);
          }
          if (speakerVoices.speaker_2 === voice.voiceId) {
            onSpeakerVoiceChange?.("speaker_2", voice.voiceId);
          }
        }
        if (expandedVoiceId === voice.voiceId) setExpandedVoiceId(null);
        setLibraryMessage(`"${displayName}" rimossa dal tuo account ElevenLabs.`);
      } catch (err) {
        console.error("Errore rimozione voce ElevenLabs:", err);
        setVoiceRemoveError(
          err.response?.data?.error || `Impossibile rimuovere "${displayName}".`
        );
      } finally {
        setRemovingVoiceId(null);
      }
    },
    [
      expandedVoiceId,
      getDisplayName,
      isMultiSpeaker,
      onSpeakerVoiceChange,
      onVoiceChange,
      selectedVoiceId,
      speakerVoices,
    ]
  );

  const handleMetaChange = useCallback((voiceId, field, value) => {
    setVoiceMeta((previous) => ({
      ...previous,
      [voiceId]: { ...EMPTY_VOICE_META, ...previous[voiceId], [field]: value },
    }));
  }, []);

  const persistVoiceMeta = useCallback(async (voiceId, meta) => {
    if (!VOICES_DATABASE_ID || !VOICES_COLLECTION_ID) {
      setMetaError("La collection delle voci non è configurata.");
      return;
    }

    const payload = {
      vocePersonalizzata: (meta?.vocePersonalizzata || "").trim(),
      descrizione_voce: (meta?.descrizione_voce || "").trim(),
    };

    try {
      const existing = await databases.current.listDocuments(
        VOICES_DATABASE_ID,
        VOICES_COLLECTION_ID,
        [Query.equal("voceOriginale", [voiceId])]
      );

      if (existing.documents.length > 0) {
        await databases.current.updateDocument(
          VOICES_DATABASE_ID,
          VOICES_COLLECTION_ID,
          existing.documents[0].$id,
          payload
        );
      } else {
        await databases.current.createDocument(
          VOICES_DATABASE_ID,
          VOICES_COLLECTION_ID,
          ID.unique(),
          { voceOriginale: voiceId, ...payload }
        );
      }

      setVoiceMeta((previous) => ({ ...previous, [voiceId]: payload }));
      setMetaError("");
    } catch (err) {
      console.error("Errore salvataggio metadati voce ElevenLabs:", err);
      setMetaError(
        err?.message?.includes("permissions")
          ? "Appwrite blocca il salvataggio: abilita i permessi della collection voci."
          : "Impossibile salvare nome e descrizione della voce."
      );
    }
  }, []);

  const handleProfileImageUpload = useCallback(
    async (voiceId, event) => {
      const input = event.currentTarget;
      const imageFile = input.files?.[0];
      input.value = "";
      if (!imageFile) return;

      if (!imageFile.type.startsWith("image/")) {
        setProfileImageError("Seleziona un file immagine valido.");
        return;
      }

      setProfileImageError("");
      setUploadingVoiceId(voiceId);

      try {
        const currentUser = await account.get();
        const extension = imageFile.name.includes(".")
          ? imageFile.name.slice(imageFile.name.lastIndexOf("."))
          : "";
        const namedImageFile = new File([imageFile], `${voiceId}${extension}`, {
          type: imageFile.type,
          lastModified: imageFile.lastModified,
        });

        const uploadedFile = await storage.current.createFile({
          bucketId: PROFILE_IMAGE_BUCKET_ID,
          fileId: ID.unique(),
          file: namedImageFile,
          permissions: [
            Permission.read(Role.users()),
            Permission.update(Role.user(currentUser.$id)),
            Permission.delete(Role.user(currentUser.$id)),
          ],
        });

        const previousImages = profileImageFiles.filter((file) =>
          isProfileImageForVoice(file, voiceId)
        );
        const failedDeletes = [];
        for (const previousImage of previousImages) {
          try {
            await storage.current.deleteFile(PROFILE_IMAGE_BUCKET_ID, previousImage.$id);
          } catch (err) {
            console.error("Errore rimozione immagine profilo precedente:", err);
            failedDeletes.push(previousImage.$id);
          }
        }

        setProfileImageFiles((currentFiles) => [
          uploadedFile,
          ...currentFiles.filter(
            (file) =>
              !isProfileImageForVoice(file, voiceId) || failedDeletes.includes(file.$id)
          ),
        ]);

        if (failedDeletes.length > 0) {
          setProfileImageError(
            "Immagine caricata, ma non è stato possibile rimuovere quella precedente."
          );
        }
      } catch (err) {
        console.error("Errore caricamento immagine profilo:", err);
        setProfileImageError("Impossibile caricare l'immagine profilo.");
      } finally {
        setUploadingVoiceId(null);
      }
    },
    [profileImageFiles]
  );

  const handleUseLibraryVoice = useCallback(
    async (voice) => {
      setLibraryMessage("");
      setLibraryError("");

      if (plan.isFree) {
        setLibraryError(
          "Il piano ElevenLabs gratuito non consente di usare le voci della libreria via API."
        );
        return;
      }

      if (ownedVoiceIds.has(voice.voiceId)) {
        onVoiceChange?.({ voiceId: voice.voiceId, name: getDisplayName(voice) });
        setTab("mine");
        setLibraryMessage(`"${getDisplayName(voice)}" è già nella tua collezione.`);
        return;
      }

      try {
        setAddingVoiceId(voice.voiceId);
        const response = await axios.post(`${SERVER_URL}/elevenlabs/library/add`, {
          publicOwnerId: voice.publicOwnerId,
          voiceId: voice.voiceId,
          name: voice.name,
        });

        const newVoiceId = response.data?.voiceId || voice.voiceId;
        const updatedVoices = await fetchMyVoices();
        const addedVoice =
          updatedVoices.find((item) => item.voiceId === newVoiceId) || {
            voiceId: newVoiceId,
            name: voice.name,
          };

        onVoiceChange?.({ voiceId: addedVoice.voiceId, name: addedVoice.name });
        setTab("mine");
        setLibraryMessage(`"${addedVoice.name}" aggiunta e selezionata.`);
      } catch (err) {
        console.error("Errore aggiunta voce ElevenLabs:", err);
        setLibraryError(
          err.response?.data?.error ||
            `Impossibile aggiungere "${voice.name}" alla tua collezione.`
        );
      } finally {
        setAddingVoiceId(null);
      }
    },
    [fetchMyVoices, getDisplayName, onVoiceChange, ownedVoiceIds, plan.isFree]
  );

  const handleCloneFilesChange = useCallback((event) => {
    const selectedFiles = Array.from(event.target.files || []);
    setCloneError("");

    if (selectedFiles.length === 0) {
      setCloneFiles([]);
      return;
    }
    if (selectedFiles.length > CLONE_MAX_FILES) {
      setCloneFiles([]);
      setCloneError(`Puoi caricare al massimo ${CLONE_MAX_FILES} file audio.`);
      return;
    }

    const invalidTypeFile = selectedFiles.find(
      (file) => !file.type.startsWith("audio/") && !CLONE_AUDIO_EXTENSIONS.test(file.name)
    );
    if (invalidTypeFile) {
      setCloneFiles([]);
      setCloneError(`"${invalidTypeFile.name}" non è un file audio supportato.`);
      return;
    }

    const oversizedFile = selectedFiles.find((file) => file.size > CLONE_MAX_FILE_BYTES);
    if (oversizedFile) {
      setCloneFiles([]);
      setCloneError(`"${oversizedFile.name}" supera i 10 MB. Scegli un file più piccolo.`);
      return;
    }

    setCloneFiles(selectedFiles);
  }, []);

  const handleCloneVoice = useCallback(
    async (event) => {
      event.preventDefault();
      if (isCloning) return;

      const name = cloneName.trim();
      if (!name) {
        setCloneError("Inserisci un nome per la voce clonata.");
        return;
      }
      if (cloneFiles.length === 0) {
        setCloneError("Seleziona almeno un file audio da clonare.");
        return;
      }

      try {
        setIsCloning(true);
        setCloneError("");
        setCloneMessage("");

        const formData = new FormData();
        formData.append("name", name);
        if (cloneDescription.trim()) {
          formData.append("description", cloneDescription.trim());
        }
        formData.append("remove_background_noise", cloneRemoveNoise ? "true" : "false");
        cloneFiles.forEach((file) => formData.append("files", file, file.name));

        const response = await axios.post(`${SERVER_URL}/elevenlabs/voices/clone`, formData, {
          timeout: 180000,
          maxBodyLength: Infinity,
          maxContentLength: Infinity,
        });

        const newVoiceId = response.data?.voiceId;
        const updatedVoices = await fetchMyVoices();

        setCloneName("");
        setCloneDescription("");
        setCloneFiles([]);
        setCloneRemoveNoise(false);

        if (newVoiceId) {
          const addedVoice = updatedVoices.find((item) => item.voiceId === newVoiceId) || {
            voiceId: newVoiceId,
            name,
          };
          if (response.data?.requiresVerification) {
            setCloneMessage(
              `"${addedVoice.name}" è stata creata, ma ElevenLabs richiede una verifica prima di poterla usare.`
            );
          } else if (isMultiSpeaker) {
            setCloneMessage(`"${addedVoice.name || name}" clonata. Assegnala a uno speaker.`);
          } else {
            onVoiceChange?.({ voiceId: addedVoice.voiceId, name: addedVoice.name || name });
            setCloneMessage(`"${addedVoice.name || name}" clonata e selezionata.`);
          }
        } else {
          setCloneMessage(`"${name}" clonata.`);
        }
        setTab("mine");
      } catch (err) {
        console.error("Errore clonazione voce ElevenLabs:", err);
        setCloneError(
          err.response?.data?.error ||
            "Impossibile clonare la voce. Controlla i file audio e riprova."
        );
      } finally {
        setIsCloning(false);
      }
    },
    [
      cloneDescription,
      cloneFiles,
      cloneName,
      cloneRemoveNoise,
      fetchMyVoices,
      isCloning,
      isMultiSpeaker,
      onVoiceChange,
    ]
  );

  const renderMyVoiceItem = (voice) => {
    const assignedSpeaker = isMultiSpeaker
      ? Object.entries(speakerVoices).find(
          ([, assignedVoiceId]) => assignedVoiceId === voice.voiceId
        )?.[0]
      : null;
    const isSingleSelected = selectedVoiceId === voice.voiceId;
    const isSelected = isMultiSpeaker ? Boolean(assignedSpeaker) : isSingleSelected;
    const isPlaying = playingVoiceId === voice.voiceId;
    const displayName = getDisplayName(voice);
    const meta = voiceMeta[voice.voiceId] || EMPTY_VOICE_META;
    const profileImage = profileImageFiles.find((file) =>
      isProfileImageForVoice(file, voice.voiceId)
    );
    const profileImageUrl =
      profileImage && !failedProfileImageIds[profileImage.$id]
        ? storage.current.getFileView({
            bucketId: PROFILE_IMAGE_BUCKET_ID,
            fileId: profileImage.$id,
          })
        : null;
    const previewSrc = `${SERVER_URL}/elevenlabs/preview/${encodeURIComponent(voice.voiceId)}`;
    const isPanelOpen = isMultiSpeaker
      ? expandedVoiceId === voice.voiceId
      : isSingleSelected && expandedVoiceId === voice.voiceId;

    return (
      <div
        key={`mine-${voice.voiceId}`}
        className={`music-item${isSelected ? " selected" : ""}`}
        role={isMultiSpeaker ? "listitem" : "option"}
        aria-selected={isMultiSpeaker ? undefined : isSingleSelected}
        tabIndex={isMultiSpeaker ? undefined : 0}
        onClick={isMultiSpeaker ? undefined : () => handleSelect(voice)}
        onKeyDown={
          isMultiSpeaker
            ? undefined
            : (event) => {
                if (event.target.tagName === "INPUT" || event.target.tagName === "BUTTON") return;
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  handleSelect(voice);
                }
              }
        }
      >
        <div className="voce-item-upper">
          <audio
            ref={(element) => {
              audioRefs.current[voice.voiceId] = element;
            }}
            src={previewSrc}
            onEnded={() =>
              setPlayingVoiceId((current) =>
                current === voice.voiceId ? null : current
              )
            }
            onError={() => handlePreviewError(voice, false)}
            preload="none"
          />

          <div className="voice-avatar-control">
            <button
              type="button"
              aria-label={
                isPlaying
                  ? `Pausa anteprima di ${displayName}`
                  : `Riproduci anteprima in italiano di ${displayName}`
              }
              title="Anteprima in italiano"
              className={`play-button voice-avatar-button${isPlaying ? " playing" : ""}`}
              onClick={(event) => {
                event.stopPropagation();
                handlePreview(voice.voiceId);
              }}
            >
              {profileImageUrl ? (
                <img
                  src={profileImageUrl}
                  alt=""
                  onError={() => {
                    setFailedProfileImageIds((current) => ({
                      ...current,
                      [profileImage.$id]: true,
                    }));
                    setProfileImageError(
                      `Impossibile visualizzare l'immagine per ${voice.name}.`
                    );
                  }}
                />
              ) : (
                <span className="voice-avatar-placeholder" aria-hidden="true">
                  {displayName.slice(0, 1).toLocaleUpperCase("it")}
                </span>
              )}
              <span className="voice-avatar-play-indicator" aria-hidden="true">
                <FontAwesomeIcon icon={isPlaying ? faPause : faPlay} />
              </span>
            </button>
            <button
              type="button"
              className="voice-image-upload"
              aria-label={`Carica immagine profilo per ${displayName}`}
              title={
                uploadingVoiceId === voice.voiceId
                  ? "Caricamento immagine..."
                  : "Carica immagine profilo"
              }
              disabled={uploadingVoiceId !== null}
              onClick={(event) => {
                event.stopPropagation();
                profileImageInputRefs.current[voice.voiceId]?.click();
              }}
            >
              <FontAwesomeIcon icon={faCamera} />
            </button>
            <input
              ref={(element) => {
                profileImageInputRefs.current[voice.voiceId] = element;
              }}
              className="voice-image-input"
              type="file"
              accept="image/*"
              aria-label={`Seleziona immagine profilo per ${displayName}`}
              onClick={(event) => event.stopPropagation()}
              onChange={(event) => handleProfileImageUpload(voice.voiceId, event)}
            />
          </div>

          <div className="voice-item-middle-upper">
            <input
              className={
                !isMultiSpeaker && isSingleSelected
                  ? "voice-name-input-selected"
                  : "voice-name-input"
              }
              value={meta.vocePersonalizzata}
              placeholder={voice.name}
              aria-label={`Nome personalizzato per ${voice.name}`}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
              onChange={(event) =>
                handleMetaChange(voice.voiceId, "vocePersonalizzata", event.target.value)
              }
              onBlur={() =>
                persistVoiceMeta(voice.voiceId, voiceMeta[voice.voiceId] || EMPTY_VOICE_META)
              }
            />
            <label className="attributi-voce">
              Voce ElevenLabs · {getCategoryLabel(voice.category)}
            </label>
            {previewNotes[voice.voiceId] && (
              <span className="elevenlabs-preview-note">{previewNotes[voice.voiceId]}</span>
            )}
          </div>

          <div className="voice-item-right-upper">
            {!isMultiSpeaker && (
              <div
                className={
                  isSingleSelected
                    ? "outer-selection-circle-selected"
                    : "outer-selection-circle"
                }
              >
                <div
                  className={
                    isSingleSelected
                      ? "inner-selection-circle-selected"
                      : "inner-selection-circle"
                  }
                ></div>
              </div>
            )}
            <button
              type="button"
              className="open-close-voice-info"
              aria-label={
                isPanelOpen ? "Nascondi dettagli voce" : "Mostra dettagli voce"
              }
              aria-expanded={isPanelOpen}
              onClick={(event) => toggleVoiceInfo(event, voice)}
            >
              <FontAwesomeIcon icon={isPanelOpen ? faAngleUp : faAngleDown} />
            </button>
          </div>
        </div>

        {isMultiSpeaker && (
          <div className="speaker-assignment-buttons" role="group" aria-label={`Assegna ${displayName}`}>
            {["speaker_1", "speaker_2"].map((speakerId, index) => {
              const otherSpeakerId =
                speakerId === "speaker_1" ? "speaker_2" : "speaker_1";
              const assignedHere = speakerVoices[speakerId] === voice.voiceId;
              const assignedElsewhere =
                speakerVoices[otherSpeakerId] === voice.voiceId && !assignedHere;
              return (
                <button
                  key={speakerId}
                  type="button"
                  className={`speaker-assignment-button ${assignedHere ? "assigned" : ""}`}
                  disabled={assignedElsewhere}
                  aria-pressed={assignedHere}
                  onClick={(event) => {
                    event.stopPropagation();
                    onSpeakerVoiceChange?.(speakerId, voice.voiceId);
                  }}
                >
                  Speaker {index + 1}
                </button>
              );
            })}
          </div>
        )}

        {isPanelOpen && (
          <>
            <hr className="voice-divider"></hr>
            <div className="voice-description">
              <span>Descrizione della voce</span>
              <textarea
                value={meta.descrizione_voce}
                placeholder="Aggiungi una descrizione per questa voce..."
                aria-label={`Descrizione della voce ${voice.name}`}
                onClick={(event) => event.stopPropagation()}
                onKeyDown={(event) => event.stopPropagation()}
                onChange={(event) =>
                  handleMetaChange(voice.voiceId, "descrizione_voce", event.target.value)
                }
                onBlur={() =>
                  persistVoiceMeta(voice.voiceId, voiceMeta[voice.voiceId] || EMPTY_VOICE_META)
                }
              />
              {voice.category !== "premade" && (
                <button
                  type="button"
                  className="elevenlabs-voice-remove-button"
                  onClick={(event) => {
                    event.stopPropagation();
                    handleRemoveVoice(voice);
                  }}
                  disabled={removingVoiceId !== null}
                >
                  <FontAwesomeIcon icon={faTrash} />
                  Rimuovi dal mio account
                </button>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  const renderLibraryVoiceItem = (voice) => {
    const isOwned = ownedVoiceIds.has(voice.voiceId);
    const isPlaying = playingVoiceId === voice.voiceId;
    const meta = [
      voice.language?.toLocaleUpperCase("it"),
      voice.category,
      formatUseCase(voice.useCase),
    ]
      .filter(Boolean)
      .join(" · ");

    return (
      <div
        key={`library-${voice.voiceId}`}
        className="music-item elevenlabs-library-item"
        role="listitem"
      >
        <div className="voce-item-upper">
          <audio
            ref={(element) => {
              audioRefs.current[voice.voiceId] = element;
            }}
            src={voice.previewUrl || undefined}
            onEnded={() =>
              setPlayingVoiceId((current) =>
                current === voice.voiceId ? null : current
              )
            }
            onError={() => handlePreviewError(voice, true)}
            preload="none"
          />

          <div className="voice-avatar-control">
            <button
              type="button"
              className={`play-button voice-avatar-button${isPlaying ? " playing" : ""}`}
              aria-label={
                isPlaying
                  ? `Pausa anteprima di ${voice.name}`
                  : `Riproduci anteprima ufficiale di ${voice.name}`
              }
              title={voice.previewUrl ? "Anteprima ufficiale ElevenLabs" : "Anteprima non disponibile"}
              disabled={!voice.previewUrl}
              onClick={(event) => {
                event.stopPropagation();
                handlePreview(voice.voiceId);
              }}
            >
              <span className="voice-avatar-placeholder" aria-hidden="true">
                {voice.name.slice(0, 1).toLocaleUpperCase("it")}
              </span>
              <span className="voice-avatar-play-indicator" aria-hidden="true">
                <FontAwesomeIcon icon={isPlaying ? faPause : faPlay} />
              </span>
            </button>
          </div>

          <div className="voice-item-middle-upper">
            <span className="elevenlabs-voice-name">{voice.name}</span>
            {voice.description && (
              <span className="attributi-voce">{voice.description}</span>
            )}
            {meta && <span className="elevenlabs-library-meta">{meta}</span>}
          </div>

          <div className="elevenlabs-library-actions">
            {isOwned ? (
              <span className="elevenlabs-owned-label">Già aggiunta</span>
            ) : (
              <button
                type="button"
                className="elevenlabs-add-voice-button"
                onClick={() => handleUseLibraryVoice(voice)}
                disabled={Boolean(addingVoiceId) || plan.isFree}
                title={
                  plan.isFree
                    ? "Richiede un piano ElevenLabs a pagamento: le voci della libreria non sono utilizzabili via API col piano gratuito"
                    : "Aggiungi la voce alla tua collezione"
                }
              >
                {addingVoiceId === voice.voiceId
                  ? "Aggiungo..."
                  : plan.isFree
                    ? "Piano free"
                    : "Usa"}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  if (tab === "mine" && loading) {
    return (
      <div className="musicpicker-container">
        <h1 className="music-section-title">Selezione voci</h1>
        <p className="loading-message">Caricamento voci in corso…</p>
      </div>
    );
  }

  if (tab === "mine" && error) {
    return (
      <div className="musicpicker-container">
        <h1 className="music-section-title">Selezione voci</h1>
        <p className="error-message" role="alert">{error}</p>
      </div>
    );
  }

  return (
    <div className="musicpicker-container">
      <h1 className="music-section-title">
        {isMultiSpeaker ? "Voci per speaker" : "Selezione voci"}
      </h1>
      {isMultiSpeaker && (
        <p className="speaker-selector-hint">Assegna una voce a ciascuno speaker.</p>
      )}

      <div className="elevenlabs-source-switch" role="group" aria-label="Fonte delle voci">
        <button
          type="button"
          className={tab === "mine" ? "selected" : ""}
          aria-pressed={tab === "mine"}
          onClick={() => setTab("mine")}
        >
          Le mie voci
        </button>
        <button
          type="button"
          className={tab === "library" ? "selected" : ""}
          aria-pressed={tab === "library"}
          onClick={() => setTab("library")}
        >
          Libreria
        </button>
        <button
          type="button"
          className={tab === "clone" ? "selected" : ""}
          aria-pressed={tab === "clone"}
          onClick={() => {
            setTab("clone");
            setCloneError("");
          }}
        >
          Clona voce
        </button>
      </div>

      {tab === "mine" ? (
        <>
          {voiceRemoveError && (
            <p className="error-message" role="alert">{voiceRemoveError}</p>
          )}
          {metaError && <p className="error-message" role="alert">{metaError}</p>}
          {profileImageError && (
            <p className="error-message" role="alert">{profileImageError}</p>
          )}
          {libraryMessage && (
            <p className="elevenlabs-library-status" role="status">{libraryMessage}</p>
          )}

          {cloneMessage && (
            <p className="elevenlabs-library-status" role="status">{cloneMessage}</p>
          )}

          <input
            type="search"
            className="voice-search-input"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder="Cerca per nome o descrizione..."
            aria-label="Cerca voci per nome o descrizione"
          />

          {filteredVoices.length > 0 ? (
            <div
              className="music-list-container"
              role="listbox"
              aria-label="Elenco voci"
            >
              {filteredVoices.map(renderMyVoiceItem)}
            </div>
          ) : (
            <p className="voice-search-empty" role="status">Nessuna voce trovata.</p>
          )}
        </>
      ) : tab === "library" ? (
        <>
          <p className="speaker-selector-hint">
            Cerca per nome oppure filtra per lingua: IT, EN, ES… oppure italiano, inglese.
          </p>

          {plan.isFree && (
            <p className="elevenlabs-plan-warning" role="note">
              Piano {plan.tier || "free"}: ElevenLabs non consente di usare le voci della libreria
              per la sintesi via API. Le voci premade restano utilizzabili; per aggiungere e usare
              queste voci serve un piano a pagamento.
            </p>
          )}

          <input
            type="search"
            className="voice-search-input"
            value={libraryQuery}
            onChange={(event) => setLibraryQuery(event.target.value)}
            placeholder="Cerca o scrivi una lingua (IT, EN...)"
            aria-label="Cerca nella libreria ElevenLabs o filtra per lingua"
          />

          {libraryLanguage && (
            <div className="elevenlabs-language-chip">
              <span>
                Lingua: {getLanguageLabel(libraryLanguage)} ({libraryLanguage.toUpperCase()})
              </span>
              <button
                type="button"
                onClick={() => setLibraryQuery("")}
                aria-label="Rimuovi filtro lingua"
                title="Rimuovi filtro lingua"
              >
                ×
              </button>
            </div>
          )}

          {libraryLoading && <p className="loading-message">Caricamento libreria in corso…</p>}
          {libraryError && <p className="error-message" role="alert">{libraryError}</p>}
          {libraryMessage && (
            <p className="elevenlabs-library-status" role="status">{libraryMessage}</p>
          )}

          {!libraryLoading && !libraryError && (
            <div
              className="music-list-container"
              role="list"
              aria-label="Voci della libreria ElevenLabs"
            >
              {libraryVoices.map(renderLibraryVoiceItem)}

              {libraryVoices.length === 0 && (
                <p className="voice-search-empty">Nessuna voce trovata nella libreria.</p>
              )}

              {libraryHasMore && (
                <div className="elevenlabs-library-footer">
                  <button
                    type="button"
                    className="elevenlabs-load-more"
                    disabled={loadingMore}
                    onClick={() => {
                      const { search, language } = resolveLanguageFilter(libraryQuery);
                      loadLibrary(search, language, libraryPage + 1, true);
                    }}
                  >
                    {loadingMore ? "Caricamento..." : "Carica altre voci"}
                  </button>
                </div>
              )}

              {!libraryHasMore && libraryVoices.length > 0 && (
                <p className="elevenlabs-library-status">
                  {libraryTotal > 0
                    ? `Mostrate ${libraryVoices.length} di ${libraryTotal.toLocaleString("it-IT")} voci.`
                    : "Fine dei risultati."}
                </p>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <p className="speaker-selector-hint">
            Clona una voce dai tuoi file audio. La nuova voce compare in "Le mie voci".
          </p>

          {plan.isFree && (
            <p className="elevenlabs-plan-warning" role="note">
              Piano {plan.tier || "free"}: la clonazione delle voci non è disponibile con il piano gratuito.
            </p>
          )}

          {cloneError && (
            <p className="error-message" role="alert">{cloneError}</p>
          )}
          {voiceRemoveError && (
            <p className="error-message" role="alert">{voiceRemoveError}</p>
          )}

          <div className="elevenlabs-cloned-list">
            <div className="elevenlabs-cloned-list-head">
              <span>Voci clonate</span>
              <strong>{clonedVoices.length}</strong>
            </div>
            {clonedVoices.length === 0 ? (
              <p className="elevenlabs-clone-hint">
                Nessuna voce clonata presente nel tuo account.
              </p>
            ) : (
              <ul>
                {clonedVoices.map((voice) => {
                  const displayName = getDisplayName(voice);
                  return (
                    <li key={voice.voiceId}>
                      <div className="elevenlabs-cloned-voice-info">
                        <span className="elevenlabs-voice-name">{displayName}</span>
                        <span className="elevenlabs-clone-hint">Voce clonata</span>
                      </div>
                      <button
                        type="button"
                        className="elevenlabs-voice-remove-button"
                        onClick={() => handleRemoveVoice(voice)}
                        disabled={removingVoiceId !== null}
                      >
                        <FontAwesomeIcon icon={faTrash} />
                        {removingVoiceId === voice.voiceId ? "Elimino..." : "Elimina"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <form className="elevenlabs-clone-form" onSubmit={handleCloneVoice}>
            <label>
              <span>Nome voce *</span>
              <input
                type="text"
                value={cloneName}
                onChange={(event) => setCloneName(event.target.value)}
                placeholder="Es. La mia voce"
                maxLength={100}
                required
              />
            </label>
            <label>
              <span>Descrizione</span>
              <input
                type="text"
                value={cloneDescription}
                onChange={(event) => setCloneDescription(event.target.value)}
                placeholder="Es. Voce calda per spot radio"
                maxLength={500}
              />
            </label>
            <label>
              <span>File audio *</span>
              <input
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac,.webm,.opus"
                multiple
                onChange={handleCloneFilesChange}
              />
            </label>
            {cloneFiles.length > 0 && (
              <ul className="elevenlabs-clone-file-list">
                {cloneFiles.map((file) => (
                  <li key={`${file.name}-${file.size}`}>
                    <span>{file.name}</span>
                    <span>{formatFileSize(file.size)}</span>
                  </li>
                ))}
              </ul>
            )}
            <label className="elevenlabs-clone-checkbox">
              <input
                type="checkbox"
                checked={cloneRemoveNoise}
                onChange={(event) => setCloneRemoveNoise(event.target.checked)}
              />
              <span>Rimuovi il rumore di fondo</span>
            </label>
            <p className="elevenlabs-clone-hint">
              Usa campioni chiari, senza musica, di almeno 30 secondi. Attiva la rimozione del
              rumore solo se i campioni sono rumorosi. Massimo 10 MB per file.
            </p>
            <div className="elevenlabs-clone-actions">
              <button
                type="submit"
                className="elevenlabs-clone-submit"
                disabled={isCloning || plan.isFree}
              >
                {isCloning ? "Clonazione in corso..." : "Clona voce"}
              </button>
              <button
                type="button"
                className="elevenlabs-clone-cancel"
                onClick={() => {
                  setTab("mine");
                  setCloneError("");
                }}
                disabled={isCloning}
              >
                Annulla
              </button>
            </div>
          </form>
        </>
      )}
    </div>
  );
}

export default ElevenLabsVoiceSelector;
