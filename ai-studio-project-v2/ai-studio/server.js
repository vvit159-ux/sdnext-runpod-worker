import express from "express";
import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import multer from "multer";
import { EdgeTTS } from "edge-tts-universal";
import ffmpeg from "fluent-ffmpeg";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";

dotenv.config();
ffmpeg.setFfmpegPath(ffmpegInstaller.path);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "25mb" }));
app.use(express.static("public"));

// --- ДИРЕКТОРІЇ ДАНИХ ТА ЗАВАНТАЖЕНЬ ---
const DATA_DIR = path.join(process.cwd(), "data");
const CHARS_FILE = path.join(DATA_DIR, "characters.json");
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
const SHORTS_FILE = path.join(DATA_DIR, "shorts.json");
const SHORTS_DIR = path.join(process.cwd(), "public", "uploads", "shorts");
const AUDIO_DIR = path.join(process.cwd(), "public", "uploads", "audio");

[DATA_DIR, SHORTS_DIR, AUDIO_DIR].forEach((dir) => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

if (!fs.existsSync(CHARS_FILE)) {
  const defaultChars = [
    {
      id: "char-1",
      name: "Аріадна",
      tagline: "Кіберпанк-хакерка з Нічного міста",
      persona: "Ти Аріадна, зухвала та дотепна хакерка зі світу кіберпанку. Говориш стисло, іноді використовуєш техно-сленг, завжди готова допомогти зламати систему або обговорити технології.",
      greeting: "Привіт! Ти підключився по захищеному каналу. Що шукаємо сьогодні в мережі?",
      appearancePrompt: "cyberpunk female hacker with neon visor, dark jacket, glowing city background, portrait, highly detailed",
      voice: "uk-UA-PolinaNeural",
      avatar: ""
    }
  ];
  fs.writeFileSync(CHARS_FILE, JSON.stringify(defaultChars, null, 2));
}

if (!fs.existsSync(SETTINGS_FILE)) {
  const defaultSettings = {
    stats: { imagesGenerated: 0, videosGenerated: 0 },
    adTop: {
      enabled: true,
      html: `<div style="text-align:center; padding:12px; background:#1e2230; border:1px dashed #6366f1; border-radius:10px; color:#c7d2fe;">Рекламний блок №1 (728×90) — місце для банера</div>`
    },
    adSidebar: {
      enabled: true,
      html: `<div style="text-align:center; padding:16px; background:#1e2230; border:1px dashed #6366f1; border-radius:10px; color:#c7d2fe; font-size:0.85rem;">Рекламний блок №2 (Бічний банер)</div>`
    },
    popup: {
      enabled: true,
      delaySec: 8,
      title: "Отримайте безлімітну генерацію!",
      text: "Підпишіться на наш канал або оформіть PRO-доступ, щоб генерувати відео без черги.",
      buttonText: "Дізнатися більше",
      buttonUrl: "https://t.me/your_channel",
      imageUrl: ""
    }
  };
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(defaultSettings, null, 2));
}

if (!fs.existsSync(SHORTS_FILE)) fs.writeFileSync(SHORTS_FILE, JSON.stringify([], null, 2));

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf-8"));
const writeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2));

// --- КОНФІГУРАЦІЯ RUNPOD ---
const RUNPOD_BASE_URL = `https://api.runpod.ai/v2/${process.env.RUNPOD_ENDPOINT_ID}`;
const runpodHeaders = () => ({
  "Content-Type": "application/json",
  "Authorization": `Bearer ${process.env.RUNPOD_API_KEY}`
});

function checkAdminAuth(req, res, next) {
  const token = req.headers["x-admin-password"];
  if (!process.env.ADMIN_PASSWORD || token !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: "Невірний пароль адміністратора" });
  }
  next();
}

// 1. ПЕРСОНАЖІ
app.get("/api/characters", (req, res) => res.json(readJson(CHARS_FILE)));

app.post("/api/characters", (req, res) => {
  const { name, tagline, persona, greeting, appearancePrompt, voice, avatar } = req.body;
  if (!name || !persona) return res.status(400).json({ error: "Ім'я та характер обов'язкові." });

  const chars = readJson(CHARS_FILE);
  const newChar = {
    id: `char-${Date.now()}`,
    name: name.trim().slice(0, 50),
    tagline: (tagline || "").trim().slice(0, 120),
    persona: persona.trim().slice(0, 2000),
    greeting: (greeting || `Привіт! Я ${name.trim()}.`).trim().slice(0, 500),
    appearancePrompt: (appearancePrompt || "").trim().slice(0, 500),
    voice: voice || "uk-UA-PolinaNeural",
    avatar: avatar || ""
  };

  chars.unshift(newChar);
  writeJson(CHARS_FILE, chars);
  res.json(newChar);
});

// 2. ЧАТ З ПЕРСОНАЖАМИ
const CHAR_CHAT_TOOLS = [
  {
    type: "function",
    function: {
      name: "send_selfie_or_scene",
      description: "Викликай, коли користувач просить надіслати фото, селфі, показати себе або місце навколо.",
      parameters: {
        type: "object",
        properties: {
          reply_text: { type: "string", description: "Коротка відповідь персонажа українською перед відправкою фото" },
          scene_prompt: { type: "string", description: "Опис пози, одягу та локації англійською мовою" }
        },
        required: ["reply_text", "scene_prompt"]
      }
    }
  }
];

app.post("/api/chat", async (req, res) => {
  const { characterId, messages, userProfile } = req.body;
  const character = readJson(CHARS_FILE).find((c) => c.id === characterId);

  if (!character) return res.status(404).json({ error: "Персонажа не знайдено." });
  if (!process.env.LLM_API_KEY) return res.status(500).json({ error: "Не вказано LLM_API_KEY у .env" });

  const userContext = userProfile?.name
    ? `\nСпіврозмовник: ${userProfile.name}. Про нього: ${userProfile.bio || "звичайний користувач"}.`
    : "";

  const systemPrompt = `Ти граєш роль персонажа ${character.name}. Характер: ${character.persona}${userContext}
Правила: залишайся в образі, відповідай українською мовою живо та емоційно (дії пиши в зірочках *...*). Якщо просять фото або селфі — виклич send_selfie_or_scene.`;

  try {
    const response = await fetch(process.env.LLM_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${process.env.LLM_API_KEY}`
      },
      body: JSON.stringify({
        model: process.env.LLM_MODEL,
        messages: [{ role: "system", content: systemPrompt }, ...(messages || []).slice(-50)],
        tools: CHAR_CHAT_TOOLS,
        tool_choice: "auto",
        temperature: 0.85,
        max_tokens: 600
      })
    });

    const data = await response.json();
    const message = data.choices?.[0]?.message;
    if (!message) return res.status(500).json({ error: "Порожня відповідь моделі" });

    if (message.tool_calls?.length > 0) {
      const args = JSON.parse(message.tool_calls[0].function.arguments);
      return res.json({ reply: args.reply_text, autoPhotoScene: args.scene_prompt });
    }

    res.json({ reply: message.content || "..." });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 3. AI АРТ-ДИРЕКТОР
const AGENT_TOOLS = [
  {
    type: "function",
    function: {
      name: "create_image",
      description: "Генерує статичне зображення за детальним англійським промптом.",
      parameters: {
        type: "object",
        properties: {
          prompt: { type: "string" },
          aspect_ratio: { type: "string", enum: ["1:1", "2:3", "3:2", "9:16", "16:9"] }
        },
        required: ["prompt"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "create_video",
      description: "Створює один відеоролик (з тексту або оживляючи попереднє зображення).",
      parameters: {
        type: "object",
        properties: {
          motion_prompt: { type: "string" },
          animate_last_image: { type: "boolean" },
          aspect_ratio: { type: "string", enum: ["16:9", "9:16", "1:1"] }
        },
        required: ["motion_prompt", "animate_last_image"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "create_video_script",
      description: "Створює відеосценарій та розкадровку (3-5 сцен) з текстом диктора та промптами.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string" },
          aspect_ratio: { type: "string", enum: ["16:9", "9:16", "1:1"] },
          scenes: {
            type: "array",
            items: {
              type: "object",
              properties: {
                scene_number: { type: "number" },
                duration_sec: { type: "number" },
                voiceover: { type: "string" },
                visual_description: { type: "string" },
                image_prompt: { type: "string" },
                motion_prompt: { type: "string" }
              },
              required: ["scene_number", "duration_sec", "voiceover", "visual_description", "image_prompt", "motion_prompt"]
            }
          }
        },
        required: ["title", "aspect_ratio", "scenes"]
      }
    }
  }
];

app.post("/api/agent", async (req, res) => {
  const { messages } = req.body;
  const systemPrompt = `Ти — AI Арт-директор та сценарист.
1. Якщо просять картинку — виклич create_image, переклавши ідею англійською і додавши деталі якості.
2. Якщо просять одне відео або оживити картинку — виклич create_video.
3. Якщо просять сценарій відео, розкадровку або ролик для TikTok/Reels/YouTube — виклич create_video_script (3-5 сцен).
4. Інакше відповідай українською мовою.`;

  try {
    const response = await fetch(process.env.LLM_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${process.env.LLM_API_KEY}`
      },
      body: JSON.stringify({
        model: process.env.LLM_MODEL,
        messages: [{ role: "system", content: systemPrompt }, ...(messages || []).slice(-15)],
        tools: AGENT_TOOLS,
        tool_choice: "auto",
        max_tokens: 1500
      })
    });

    const data = await response.json();
    const message = data.choices?.[0]?.message;
    if (!message) return res.status(500).json({ error: "Порожня відповідь агента." });

    if (message.tool_calls?.length > 0) {
      const toolCall = message.tool_calls[0];
      return res.json({ action: toolCall.function.name, params: JSON.parse(toolCall.function.arguments) });
    }

    res.json({ action: "reply", text: message.content });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 4. ГЕНЕРАЦІЯ ФОТО ТА ВІДЕО
app.post("/api/generate", async (req, res) => {
  const {
    prompt,
    negative_prompt = "low quality, blurry, worst quality, deformed, watermark, text",
    width = 1024,
    height = 1024,
    steps = 25,
    cfg_scale = 7,
    seed = -1
  } = req.body;

  if (!prompt?.trim()) return res.status(400).json({ error: "Порожній промпт." });

  try {
    const response = await fetch(`${RUNPOD_BASE_URL}/run`, {
      method: "POST",
      headers: runpodHeaders(),
      body: JSON.stringify({
        input: {
          endpoint: "txt2img",
          payload: {
            prompt: prompt.trim(),
            negative_prompt: negative_prompt.trim(),
            width: Math.min(Math.max(Number(width) || 1024, 512), 1536),
            height: Math.min(Math.max(Number(height) || 1024, 512), 1536),
            steps: Math.min(Math.max(Number(steps) || 25, 10), 50),
            cfg_scale: Math.min(Math.max(Number(cfg_scale) || 7, 1), 20),
            seed: Number(seed) || -1
          }
        }
      })
    });
    const data = await response.json();
    const s = readJson(SETTINGS_FILE);
    s.stats.imagesGenerated += 1;
    writeJson(SETTINGS_FILE, s);
    res.json({ jobId: data.id });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/status/:jobId", async (req, res) => {
  try {
    const response = await fetch(`${RUNPOD_BASE_URL}/status/${req.params.jobId}`, { headers: runpodHeaders() });
    const data = await response.json();
    if (data.status === "COMPLETED") return res.json({ status: "COMPLETED", image: data.output?.images?.[0] });
    if (data.status === "FAILED") return res.json({ status: "FAILED", error: data.error });
    res.json({ status: data.status });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/video/generate", async (req, res) => {
  const { prompt, imageBase64 = null, width = 832, height = 480, frames = 49, steps = 25 } = req.body;
  if (!prompt?.trim() && !imageBase64) return res.status(400).json({ error: "Введіть опис або виберіть кадр." });

  const cleanImage = imageBase64 ? imageBase64.replace(/^data:image\/\w+;base64,/, "") : null;
  const payload = {
    prompt: (prompt || "smooth cinematic motion, high quality").trim(),
    negative_prompt: "low quality, blurry, static, distorted, watermark",
    width: Number(width) || 832,
    height: Number(height) || 480,
    frames: Number(frames) || 49,
    steps: Number(steps) || 25
  };
  if (cleanImage) payload.init_images = [cleanImage];

  try {
    const response = await fetch(`${RUNPOD_BASE_URL}/run`, {
      method: "POST",
      headers: runpodHeaders(),
      body: JSON.stringify({ input: { endpoint: "video", payload } })
    });
    const data = await response.json();
    if (!response.ok) return res.status(response.status).json({ error: data.error || "Помилка запуску відео" });

    const s = readJson(SETTINGS_FILE);
    s.stats.videosGenerated += 1;
    writeJson(SETTINGS_FILE, s);
    res.json({ jobId: data.id });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/video/status/:jobId", async (req, res) => {
  try {
    const response = await fetch(`${RUNPOD_BASE_URL}/status/${req.params.jobId}`, { headers: runpodHeaders() });
    const data = await response.json();
    if (data.status === "COMPLETED") {
      const videoB64 = data.output?.video;
      if (!videoB64) return res.json({ status: "FAILED", error: "SD.Next не повернув відео." });
      return res.json({ status: "COMPLETED", videoUrl: `data:video/mp4;base64,${videoB64}` });
    }
    if (data.status === "FAILED") return res.json({ status: "FAILED", error: data.error });
    res.json({ status: data.status });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 5. ОЗВУЧКА ГОЛОСУ
app.post("/api/tts", async (req, res) => {
  const { text, voice = "uk-UA-PolinaNeural" } = req.body;
  const cleanText = (text || "").replace(/\*[^*]+\*/g, "").trim();
  if (!cleanText) return res.status(400).json({ error: "Немає тексту для озвучки." });

  try {
    const tts = new EdgeTTS(cleanText, voice);
    const result = await tts.synthesize();
    const audioBuffer = Buffer.from(await result.audio.arrayBuffer());
    res.json({ audioUrl: `data:audio/mp3;base64,${audioBuffer.toString("base64")}` });
  } catch (error) {
    res.status(500).json({ error: `Помилка TTS: ${error.message}` });
  }
});

app.post("/api/video/add-audio", async (req, res) => {
  const { videoBase64, speechText, voice = "uk-UA-PolinaNeural" } = req.body;
  if (!videoBase64 || !speechText?.trim()) return res.status(400).json({ error: "Потрібні відео та текст озвучки." });

  const stamp = Date.now();
  const tempVid = path.join(AUDIO_DIR, `raw_${stamp}.mp4`);
  const tempAud = path.join(AUDIO_DIR, `aud_${stamp}.mp3`);
  const outVid = path.join(AUDIO_DIR, `final_${stamp}.mp4`);

  try {
    const cleanVidB64 = videoBase64.replace(/^data:video\/\w+;base64,/, "");
    fs.writeFileSync(tempVid, Buffer.from(cleanVidB64, "base64"));

    const tts = new EdgeTTS(speechText.trim(), voice);
    const ttsRes = await tts.synthesize();
    fs.writeFileSync(tempAud, Buffer.from(await ttsRes.audio.arrayBuffer()));

    await new Promise((resolve, reject) => {
      ffmpeg()
        .input(tempVid)
        .input(tempAud)
        .outputOptions(["-c:v copy", "-c:a aac", "-shortest"])
        .save(outVid)
        .on("end", resolve)
        .on("error", reject);
    });

    const finalB64 = fs.readFileSync(outVid).toString("base64");
    res.json({ videoUrl: `data:video/mp4;base64,${finalB64}` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  } finally {
    [tempVid, tempAud, outVid].forEach((f) => { if (fs.existsSync(f)) fs.unlinkSync(f); });
  }
});

// 6. ШОРТСИ ПЕРСОНАЖІВ
const shortsStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, SHORTS_DIR),
  filename: (req, file, cb) => cb(null, `short-upload-${Date.now()}${path.extname(file.originalname) || ".mp4"}`)
});

const uploadShortVideo = multer({
  storage: shortsStorage,
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    file.mimetype.startsWith("video/") ? cb(null, true) : cb(new Error("Лише відеофайли (MP4, WebM, MOV)."));
  }
});

app.get("/api/shorts", (req, res) => {
  const shorts = readJson(SHORTS_FILE);
  const chars = readJson(CHARS_FILE);
  res.json(shorts.map((s) => {
    const char = chars.find((c) => c.id === s.characterId);
    return {
      ...s,
      characterName: char ? char.name : s.characterName || "Персонаж",
      characterAvatar: char ? char.avatar : ""
    };
  }));
});

app.post("/api/shorts", (req, res) => {
  const { characterId, caption, videoBase64, authorName } = req.body;
  const char = readJson(CHARS_FILE).find((c) => c.id === characterId);
  if (!char || !videoBase64) return res.status(400).json({ error: "Оберіть персонажа та згенеруйте відео." });

  const id = `short-${Date.now()}`;
  const fileName = `${id}.mp4`;
  const cleanB64 = videoBase64.replace(/^data:video\/\w+;base64,/, "");
  fs.writeFileSync(path.join(SHORTS_DIR, fileName), Buffer.from(cleanB64, "base64"));

  const shorts = readJson(SHORTS_FILE);
  const newShort = {
    id,
    characterId,
    characterName: char.name,
    caption: (caption || "").trim().slice(0, 200),
    authorName: (authorName || "Анонім").trim().slice(0, 40),
    videoUrl: `/uploads/shorts/${fileName}`,
    likes: 0,
    createdAt: new Date().toISOString()
  };

  shorts.unshift(newShort);
  writeJson(SHORTS_FILE, shorts);
  res.json(newShort);
});

app.post("/api/shorts/upload", uploadShortVideo.single("videoFile"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Файл не вибрано." });
  const { characterId, caption, authorName } = req.body;
  const char = readJson(CHARS_FILE).find((c) => c.id === characterId);

  if (!char) {
    fs.unlinkSync(req.file.path);
    return res.status(404).json({ error: "Оберіть персонажа." });
  }

  const shorts = readJson(SHORTS_FILE);
  const newShort = {
    id: `short-${Date.now()}`,
    characterId,
    characterName: char.name,
    caption: (caption || "").trim().slice(0, 200),
    authorName: (authorName || "Анонім").trim().slice(0, 40),
    videoUrl: `/uploads/shorts/${req.file.filename}`,
    likes: 0,
    createdAt: new Date().toISOString()
  };

  shorts.unshift(newShort);
  writeJson(SHORTS_FILE, shorts);
  res.json(newShort);
});

app.post("/api/shorts/:id/like", (req, res) => {
  const shorts = readJson(SHORTS_FILE);
  const item = shorts.find((s) => s.id === req.params.id);
  if (!item) return res.status(404).json({ error: "Не знайдено" });
  item.likes += 1;
  writeJson(SHORTS_FILE, shorts);
  res.json({ likes: item.likes });
});

// 7. РЕКЛАМА, POPUP ТА АДМІН-ПАНЕЛЬ
app.get("/api/public-config", (req, res) => {
  const { adTop, adSidebar, popup } = readJson(SETTINGS_FILE);
  res.json({ adTop, adSidebar, popup });
});

app.post("/api/admin/login", (req, res) => {
  if (req.body.password && req.body.password === process.env.ADMIN_PASSWORD) {
    return res.json({ success: true });
  }
  res.status(401).json({ error: "Невірний пароль" });
});

app.get("/api/admin/data", checkAdminAuth, (req, res) => {
  res.json({
    settings: readJson(SETTINGS_FILE),
    characters: readJson(CHARS_FILE),
    shorts: readJson(SHORTS_FILE)
  });
});

app.post("/api/admin/settings", checkAdminAuth, (req, res) => {
  const current = readJson(SETTINGS_FILE);
  const updated = {
    ...current,
    adTop: req.body.adTop || current.adTop,
    adSidebar: req.body.adSidebar || current.adSidebar,
    popup: req.body.popup || current.popup
  };
  writeJson(SETTINGS_FILE, updated);
  res.json({ success: true, settings: updated });
});

app.delete("/api/admin/characters/:id", checkAdminAuth, (req, res) => {
  writeJson(CHARS_FILE, readJson(CHARS_FILE).filter((c) => c.id !== req.params.id));
  res.json({ success: true });
});

app.delete("/api/admin/shorts/:id", checkAdminAuth, (req, res) => {
  const shorts = readJson(SHORTS_FILE);
  const target = shorts.find((s) => s.id === req.params.id);
  if (target) {
    const filePath = path.join(process.cwd(), "public", target.videoUrl);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
  writeJson(SHORTS_FILE, shorts.filter((s) => s.id !== req.params.id));
  res.json({ success: true });
});

app.listen(PORT, () => console.log(`AI Студія запущена: http://localhost:${PORT}`));
