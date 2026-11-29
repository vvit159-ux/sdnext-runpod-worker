// --- ПЕРЕМИКАННЯ ВКЛАДОК ---
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn, .tab-content").forEach((el) => el.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(btn.dataset.tab).classList.add("active");
  });
});

// --- БАЗОВІ ФУНКЦІЇ RUNPOD ---
async function runSdNextImage(prompt, width = 1024, height = 1024, steps = 25, negative_prompt) {
  const res = await fetch("/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, width, height, steps, negative_prompt })
  });
  const { jobId, error } = await res.json();
  if (!res.ok || error) throw new Error(error || "Помилка запуску генерації");

  while (true) {
    await new Promise((r) => setTimeout(r, 2500));
    const st = await (await fetch(`/api/status/${jobId}`)).json();
    if (st.status === "COMPLETED") return `data:image/png;base64,${st.image}`;
    if (st.status === "FAILED") throw new Error(st.error || "Помилка генерації");
  }
}

async function runSdNextVideo(prompt, imageBase64 = null, width = 832, height = 480, frames = 49) {
  const res = await fetch("/api/video/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, imageBase64, width, height, frames })
  });
  const { jobId, error } = await res.json();
  if (!res.ok || error) throw new Error(error || "Помилка запуску відео");

  while (true) {
    await new Promise((r) => setTimeout(r, 3000));
    const st = await (await fetch(`/api/video/status/${jobId}`)).json();
    if (st.status === "COMPLETED") return st.videoUrl;
    if (st.status === "FAILED") throw new Error(st.error || "Помилка рендерингу відео");
  }
}

// ==========================================
// 1. AI АРТ-ДИРЕКТОР
// ==========================================
const RATIO_MAP = { "1:1": [1024, 1024], "2:3": [832, 1216], "3:2": [1216, 832], "9:16": [768, 1344], "16:9": [1344, 768] };
const VIDEO_RATIO_MAP = { "16:9": [832, 480], "9:16": [480, 832], "1:1": [640, 640] };

let agentMessages = [
  { role: "assistant", content: "Привіт! Я твій AI Арт-директор. Опиши ідею — я створю фото, відео або розпишу сценарій ролика по сценах." }
];
let lastAgentImage = null;

function renderAgentMessages() {
  const box = document.getElementById("agentMessages");
  box.innerHTML = "";

  agentMessages.forEach((m) => {
    const div = document.createElement("div");
    div.className = `msg ${m.role === "user" ? "user" : "bot"}`;
    if (m.script) div.style.maxWidth = "92%";

    const textEl = document.createElement("div");
    textEl.textContent = m.content;
    div.appendChild(textEl);

    if (m.image) {
      const img = document.createElement("img");
      img.src = m.image;
      div.appendChild(img);
    }
    if (m.video) {
      const vid = document.createElement("video");
      vid.src = m.video;
      vid.controls = true; vid.autoplay = true; vid.loop = true; vid.muted = true;
      div.appendChild(vid);
    }

    if (m.script) {
      const { aspect_ratio, scenes } = m.script;
      const [w, h] = RATIO_MAP[aspect_ratio] || [1344, 768];
      const [vw, vh] = VIDEO_RATIO_MAP[aspect_ratio] || [832, 480];

      const board = document.createElement("div");
      board.style.cssText = "margin-top:12px; display:flex; flex-direction:column; gap:12px;";

      scenes.forEach((scene) => {
        const card = document.createElement("div");
        card.style.cssText = "background:var(--panel); border:1px solid var(--border); border-radius:10px; padding:12px;";
        card.innerHTML = `
          <div style="display:flex; justify-content:space-between; margin-bottom:6px;">
            <strong>Сцена ${scene.scene_number} (${scene.duration_sec} сек)</strong>
            <span style="color:var(--muted); font-size:0.8rem;">${aspect_ratio}</span>
          </div>
          <p style="font-size:0.9rem; margin-bottom:6px;"><b>Кадр:</b> ${scene.visual_description}</p>
          <p style="font-size:0.9rem; color:#c7d2fe; margin-bottom:8px;"><b>Диктор:</b> «${scene.voiceover}»</p>
          <div class="scene-media" style="margin-bottom:8px;"></div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn-secondary btn-gen-frame">1. Згенерувати кадр</button>
            <button class="btn-secondary btn-gen-vid">2. Оживити сцену в відео</button>
          </div>
        `;

        const mediaBox = card.querySelector(".scene-media");
        const btnFrame = card.querySelector(".btn-gen-frame");
        const btnVid = card.querySelector(".btn-gen-vid");

        btnFrame.onclick = async () => {
          btnFrame.disabled = true;
          btnFrame.textContent = "Малюємо кадр...";
          try {
            const imgUrl = await runSdNextImage(scene.image_prompt, w, h);
            scene.generatedImage = imgUrl;
            mediaBox.innerHTML = `<img src="${imgUrl}" style="max-width:300px; border-radius:8px;">`;
            btnFrame.textContent = "Перегенерувати кадр";
          } catch (e) {
            alert(e.message);
            btnFrame.textContent = "1. Згенерувати кадр";
          } finally { btnFrame.disabled = false; }
        };

        btnVid.onclick = async () => {
          btnVid.disabled = true;
          btnVid.textContent = "Рендеринг відео...";
          try {
            const frames = scene.duration_sec >= 5 ? 81 : 49;
            let videoUrl = await runSdNextVideo(scene.motion_prompt, scene.generatedImage || null, vw, vh, frames);
            if (scene.voiceover) {
              const audRes = await fetch("/api/video/add-audio", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ videoBase64: videoUrl, speechText: scene.voiceover })
              });
              const audData = await audRes.json();
              if (audData.videoUrl) videoUrl = audData.videoUrl;
            }
            mediaBox.innerHTML = `<video src="${videoUrl}" controls autoplay loop style="max-width:320px; border-radius:8px;"></video>`;
            btnVid.textContent = "Перерендерити відео";
          } catch (e) {
            alert(e.message);
            btnVid.textContent = "2. Оживити сцену в відео";
          } finally { btnVid.disabled = false; }
        };
        board.appendChild(card);
      });
      div.appendChild(board);
    }
    box.appendChild(div);
  });
  box.scrollTop = box.scrollHeight;
}

async function handleAgentSend() {
  const input = document.getElementById("agentInput");
  const btn = document.getElementById("sendAgentBtn");
  const text = input.value.trim();
  if (!text) return;

  input.value = "";
  btn.disabled = true;
  agentMessages.push({ role: "user", content: text });
  renderAgentMessages();

  try {
    const res = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: agentMessages.map(({ role, content }) => ({ role, content })) })
    });
    const decision = await res.json();

    if (!res.ok || decision.error) {
      agentMessages.push({ role: "assistant", content: `Помилка: ${decision.error || "помилка сервера"}` });
    } else if (decision.action === "reply") {
      agentMessages.push({ role: "assistant", content: decision.text });
    } else if (decision.action === "create_image") {
      const { prompt, aspect_ratio = "1:1" } = decision.params;
      const [w, h] = RATIO_MAP[aspect_ratio] || [1024, 1024];
      agentMessages.push({ role: "assistant", content: `Малюю (${aspect_ratio})...\nПромпт: "${prompt}"` });
      renderAgentMessages();
      const imgUrl = await runSdNextImage(prompt, w, h);
      lastAgentImage = imgUrl;
      agentMessages[agentMessages.length - 1] = { role: "assistant", content: "Готово! Напиши «оживи це», щоб зробити відео.", image: imgUrl };
    } else if (decision.action === "create_video") {
      const { motion_prompt, animate_last_image, aspect_ratio = "16:9" } = decision.params;
      const [vw, vh] = VIDEO_RATIO_MAP[aspect_ratio] || [832, 480];
      const sourceImg = animate_last_image && lastAgentImage ? lastAgentImage : null;
      agentMessages.push({ role: "assistant", content: `Створюю відео (${aspect_ratio})...\nРух: "${motion_prompt}"` });
      renderAgentMessages();
      const videoUrl = await runSdNextVideo(motion_prompt, sourceImg, vw, vh, 49);
      agentMessages[agentMessages.length - 1] = { role: "assistant", content: "Відео готове!", video: videoUrl };
    } else if (decision.action === "create_video_script") {
      const { title, aspect_ratio, scenes } = decision.params;
      agentMessages.push({
        role: "assistant",
        content: `Сценарій готовий: «${title}» (${scenes.length} сцен, ${aspect_ratio}):`,
        script: decision.params
      });
    }
  } catch (err) {
    agentMessages.push({ role: "assistant", content: `Помилка: ${err.message}` });
  } finally {
    renderAgentMessages();
    btn.disabled = false;
  }
}

document.getElementById("sendAgentBtn").onclick = handleAgentSend;
document.getElementById("agentInput").addEventListener("keydown", (e) => { if (e.key === "Enter") handleAgentSend(); });
document.getElementById("clearAgentBtn").onclick = () => { lastAgentImage = null; agentMessages = [{ role: "assistant", content: "Чат очищено." }]; renderAgentMessages(); };

// ==========================================
// 2. ЧАТ З ПЕРСОНАЖАМИ ТА ОЗВУЧКА
// ==========================================
let characters = [];
let activeChar = null;
let chatHistory = [];
let generatedAvatarBase64 = "";

const getUserProfile = () => JSON.parse(localStorage.getItem("user_persona") || '{"name":"","bio":""}');
const getSavedChat = (char) => JSON.parse(localStorage.getItem(`chat_${char.id}`) || "null") || [{ role: "assistant", content: char.greeting }];
const saveChat = (charId, history) => localStorage.setItem(`chat_${charId}`, JSON.stringify(history.slice(-100).map(({ role, content }) => ({ role, content }))));

async function loadCharacters() {
  characters = await (await fetch("/api/characters")).json();
  renderCharacterList();
  populateShortCharacterSelect();
  if (characters.length && !activeChar) selectCharacter(characters[0]);
}

function renderCharacterList() {
  const list = document.getElementById("charList");
  list.innerHTML = "";
  characters.forEach((char) => {
    const div = document.createElement("div");
    div.className = `char-item ${activeChar?.id === char.id ? "active" : ""}`;
    div.innerHTML = `
      <img class="avatar-sm" src="${char.avatar || "https://placehold.co/100x100/181b24/94a3b8?text=" + encodeURIComponent(char.name[0])}">
      <div><strong>${char.name}</strong><br><small style="color:var(--muted)">${char.tagline || ""}</small></div>
    `;
    div.onclick = () => selectCharacter(char);
    list.appendChild(div);
  });
}

function selectCharacter(char) {
  activeChar = char;
  chatHistory = getSavedChat(char);
  document.getElementById("chatCharName").textContent = char.name;
  document.getElementById("chatCharTagline").textContent = char.tagline;
  const av = document.getElementById("chatCharAvatar");
  av.src = char.avatar || "https://placehold.co/100x100/181b24/94a3b8?text=" + encodeURIComponent(char.name[0]);
  av.classList.remove("hidden");
  renderCharacterList();
  renderMessages();
}

function renderMessages() {
  const box = document.getElementById("chatMessages");
  box.innerHTML = "";
  chatHistory.forEach((m, index) => {
    const div = document.createElement("div");
    div.className = `msg ${m.role === "user" ? "user" : "bot"}`;
    const textEl = document.createElement("div");
    textEl.textContent = m.content;
    div.appendChild(textEl);

    if (m.image) {
      const img = document.createElement("img");
      img.src = m.image;
      div.appendChild(img);
    }

    const actions = document.createElement("div");
    actions.style.cssText = "display:flex; gap:10px; margin-top:6px; font-size:0.75rem; opacity:0.8;";

    if (m.role === "assistant") {
      const speakBtn = document.createElement("span");
      speakBtn.textContent = "🔊 Прослухати";
      speakBtn.style.cursor = "pointer";
      speakBtn.onclick = async () => {
        speakBtn.textContent = "⏳ Озвучую...";
        try {
          const r = await fetch("/api/tts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text: m.content, voice: activeChar.voice || "uk-UA-PolinaNeural" })
          });
          const d = await r.json();
          if (d.audioUrl) new Audio(d.audioUrl).play();
        } finally { speakBtn.textContent = "🔊 Прослухати"; }
      };
      actions.appendChild(speakBtn);
    }

    if (index > 0) {
      const delBtn = document.createElement("span");
      delBtn.textContent = "Видалити";
      delBtn.style.cursor = "pointer";
      delBtn.onclick = () => { chatHistory.splice(index, 1); saveChat(activeChar.id, chatHistory); renderMessages(); };
      actions.appendChild(delBtn);

      if (m.role === "assistant" && index === chatHistory.length - 1) {
        const regenBtn = document.createElement("span");
        regenBtn.textContent = "Перегенерувати";
        regenBtn.style.cursor = "pointer";
        regenBtn.onclick = async () => { chatHistory.pop(); renderMessages(); await requestCharacterReply(); };
        actions.appendChild(regenBtn);
      }
    }

    div.appendChild(actions);
    box.appendChild(div);
  });
  box.scrollTop = box.scrollHeight;
}

async function requestCharacterReply() {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      characterId: activeChar.id,
      messages: chatHistory.map(({ role, content }) => ({ role, content })),
      userProfile: getUserProfile()
    })
  });
  const data = await res.json();
  chatHistory.push({ role: "assistant", content: data.reply || data.error });
  saveChat(activeChar.id, chatHistory);
  renderMessages();

  if (data.autoPhotoScene) {
    const idx = chatHistory.length - 1;
    chatHistory[idx].content += "\n*робить фото...*";
    renderMessages();
    try {
      const imgUrl = await runSdNextImage(`${activeChar.appearancePrompt}, ${data.autoPhotoScene}, masterpiece`, 832, 1216);
      chatHistory[idx].content = data.reply;
      chatHistory[idx].image = imgUrl;
      saveChat(activeChar.id, chatHistory);
      renderMessages();
    } catch {
      chatHistory[idx].content = data.reply;
      renderMessages();
    }
  }
}

async function sendMessage() {
  const input = document.getElementById("chatInput");
  const text = input.value.trim();
  if (!text || !activeChar) return;
  input.value = "";
  chatHistory.push({ role: "user", content: text });
  saveChat(activeChar.id, chatHistory);
  renderMessages();
  await requestCharacterReply();
}

document.getElementById("sendChatBtn").onclick = sendMessage;
document.getElementById("chatInput").addEventListener("keydown", (e) => { if (e.key === "Enter") sendMessage(); });
document.getElementById("resetCharChatBtn").onclick = () => { if (activeChar) { localStorage.removeItem(`chat_${activeChar.id}`); selectCharacter(activeChar); } };

document.getElementById("sendPhotoBtn").onclick = async () => {
  if (!activeChar) return;
  const scene = prompt("Що має бути на фото? (наприклад: smiling in a cafe, night street)");
  if (!scene) return;
  chatHistory.push({ role: "assistant", content: "*робить фото (~15-25 сек)...*" });
  renderMessages();
  try {
    const imgUrl = await runSdNextImage(`${activeChar.appearancePrompt}, ${scene}, highly detailed`, 832, 1216);
    chatHistory[chatHistory.length - 1] = { role: "assistant", content: "Ось, тримай!", image: imgUrl };
    saveChat(activeChar.id, chatHistory);
    renderMessages();
  } catch (err) {
    chatHistory[chatHistory.length - 1] = { role: "assistant", content: `Помилка фото: ${err.message}` };
    renderMessages();
  }
};

// --- КОНСТРУКТОР ПЕРСОНАЖА ---
document.getElementById("genAvatarBtn").onclick = async () => {
  const appearance = document.getElementById("newCharAppearance").value.trim();
  if (!appearance) return alert("Опишіть зовнішність англійською.");
  const status = document.getElementById("avatarStatusText");
  status.classList.remove("hidden");
  status.textContent = "Генерація аватара...";
  try {
    generatedAvatarBase64 = await runSdNextImage(`${appearance}, portrait, avatar, high quality`, 768, 768);
    const preview = document.getElementById("newCharAvatarPreview");
    preview.src = generatedAvatarBase64;
    preview.classList.remove("hidden");
    status.classList.add("hidden");
  } catch (err) { status.textContent = `Помилка: ${err.message}`; }
};

document.getElementById("saveCharBtn").onclick = async () => {
  const name = document.getElementById("newCharName").value.trim();
  const persona = document.getElementById("newCharPersona").value.trim();
  if (!name || !persona) return alert("Заповніть ім'я та характер.");

  const res = await fetch("/api/characters", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name,
      tagline: document.getElementById("newCharTagline").value.trim(),
      persona,
      greeting: document.getElementById("newCharGreeting").value.trim(),
      appearancePrompt: document.getElementById("newCharAppearance").value.trim(),
      voice: document.getElementById("newCharVoice").value,
      avatar: generatedAvatarBase64
    })
  });
  if (res.ok) {
    const created = await res.json();
    await loadCharacters();
    selectCharacter(created);
    document.querySelector('[data-tab="chatTab"]').click();
  }
};

// ==========================================
// 3. ФОТО-СТУДІЯ
// ==========================================
let activeStyleSuffix = "";
document.querySelectorAll(".style-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    document.querySelectorAll(".style-chip").forEach((c) => (c.style.borderColor = "var(--border)"));
    chip.style.borderColor = "var(--accent)";
    activeStyleSuffix = chip.dataset.suffix;
  });
});

document.getElementById("steps").oninput = (e) => (document.getElementById("stepsVal").textContent = e.target.value);

document.getElementById("generateBtn").onclick = async () => {
  const promptText = document.getElementById("prompt").value.trim();
  if (!promptText) return;
  const [w, h] = document.getElementById("aspect").value.split("x").map(Number);
  const steps = Number(document.getElementById("steps").value);
  const neg = document.getElementById("negative").value;

  document.getElementById("placeholder").classList.add("hidden");
  document.getElementById("resultBox").classList.add("hidden");
  document.getElementById("loader").classList.remove("hidden");

  try {
    const url = await runSdNextImage(promptText + activeStyleSuffix, w, h, steps, neg);
    document.getElementById("resultImg").src = url;
    document.getElementById("downloadBtn").href = url;
    document.getElementById("loader").classList.add("hidden");
    document.getElementById("resultBox").classList.remove("hidden");
  } catch (err) {
    alert(err.message);
    document.getElementById("loader").classList.add("hidden");
    document.getElementById("placeholder").classList.remove("hidden");
  }
};

document.getElementById("makeCharFromImgBtn").onclick = () => {
  const imgUrl = document.getElementById("resultImg").src;
  if (!imgUrl) return;
  generatedAvatarBase64 = imgUrl;
  const preview = document.getElementById("newCharAvatarPreview");
  preview.src = imgUrl;
  preview.classList.remove("hidden");
  document.getElementById("avatarStatusText").classList.add("hidden");
  document.getElementById("newCharAppearance").value = document.getElementById("prompt").value.trim();
  document.querySelector('[data-tab="createTab"]').click();
};

// ==========================================
// 4. ВІДЕО-СТУДІЯ
// ==========================================
let selectedVideoSourceBase64 = null;

function setVideoSourceImage(dataUrl) {
  selectedVideoSourceBase64 = dataUrl;
  const preview = document.getElementById("videoSourcePreview");
  const box = document.getElementById("videoSourcePreviewBox");
  if (dataUrl) { preview.src = dataUrl; box.classList.remove("hidden"); }
  else { preview.src = ""; box.classList.add("hidden"); document.getElementById("videoImageInput").value = ""; }
}

document.getElementById("videoImageInput").addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => setVideoSourceImage(reader.result);
  reader.readAsDataURL(file);
});

document.getElementById("clearVideoImgBtn").onclick = () => setVideoSourceImage(null);
document.getElementById("animateImgBtn").onclick = () => {
  const currentImg = document.getElementById("resultImg").src;
  if (!currentImg) return;
  setVideoSourceImage(currentImg);
  document.getElementById("videoPrompt").value = document.getElementById("prompt").value;
  document.querySelector('[data-tab="videoTab"]').click();
};

document.getElementById("generateVideoBtn").onclick = async () => {
  const promptText = document.getElementById("videoPrompt").value.trim();
  const [vw, vh] = document.getElementById("videoAspect").value.split("x").map(Number);
  const frames = Number(document.getElementById("videoFrames").value);
  const speechText = document.getElementById("videoSpeechText").value.trim();
  const voice = document.getElementById("videoVoiceSelect").value;

  if (!promptText && !selectedVideoSourceBase64) return alert("Введіть опис або виберіть кадр.");

  const btn = document.getElementById("generateVideoBtn");
  const placeholder = document.getElementById("videoPlaceholder");
  const loader = document.getElementById("videoLoader");
  const resultBox = document.getElementById("videoResultBox");
  const timerText = document.getElementById("videoTimerText");

  btn.disabled = true;
  placeholder.classList.add("hidden");
  resultBox.classList.add("hidden");
  loader.classList.remove("hidden");

  let sec = 0;
  const timer = setInterval(() => { sec++; timerText.textContent = `${sec} сек`; }, 1000);

  try {
    let videoUrl = await runSdNextVideo(promptText, selectedVideoSourceBase64, vw, vh, frames);
    if (speechText) {
      document.getElementById("videoStatusText").textContent = "Накладаємо голосову озвучку...";
      const audRes = await fetch("/api/video/add-audio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoBase64: videoUrl, speechText, voice })
      });
      const audData = await audRes.json();
      if (audData.videoUrl) videoUrl = audData.videoUrl;
    }

    document.getElementById("resultVideo").src = videoUrl;
    document.getElementById("downloadVideoBtn").href = videoUrl;
    document.getElementById("videoMetaInfo").textContent = `${vw}×${vh} • ${frames} кадрів`;
    loader.classList.add("hidden");
    resultBox.classList.remove("hidden");
  } catch (err) {
    alert(err.message);
    loader.classList.add("hidden");
    placeholder.classList.remove("hidden");
  } finally { clearInterval(timer); btn.disabled = false; }
};

// ==========================================
// 5. ШОРТСИ ПЕРСОНАЖІВ (ШІ + ЗОВНІШНІЙ НОСІЙ + СВАЙПИ)
// ==========================================
let shortsList = [];
let currentShortIndex = 0;
let draftShortVideoBase64 = null;

async function loadShorts() {
  shortsList = await (await fetch("/api/shorts")).json();
  renderCurrentShort();
}

function populateShortCharacterSelect() {
  const select = document.getElementById("shortCharSelect");
  select.innerHTML = "";
  characters.forEach((c) => {
    const opt = document.createElement("option");
    opt.value = c.id;
    opt.textContent = c.name;
    select.appendChild(opt);
  });
}

function renderCurrentShort() {
  const emptyBox = document.getElementById("shortsEmpty");
  const card = document.getElementById("shortsPlayerCard");
  const counter = document.getElementById("shortCounter");

  if (!shortsList.length) {
    emptyBox.classList.remove("hidden");
    card.classList.add("hidden");
    counter.textContent = "0 / 0";
    return;
  }

  emptyBox.classList.add("hidden");
  card.classList.remove("hidden");
  if (currentShortIndex >= shortsList.length) currentShortIndex = 0;
  if (currentShortIndex < 0) currentShortIndex = shortsList.length - 1;

  const item = shortsList[currentShortIndex];
  counter.textContent = `${currentShortIndex + 1} / ${shortsList.length}`;
  const videoEl = document.getElementById("shortVideoEl");
  videoEl.src = item.videoUrl;
  videoEl.play().catch(() => {});

  document.getElementById("shortCharName").textContent = item.characterName;
  document.getElementById("shortAuthor").textContent = `Автор: ${item.authorName}`;
  document.getElementById("shortCaption").textContent = item.caption;
  document.getElementById("shortLikesCount").textContent = item.likes;
  document.getElementById("shortCharAvatar").src = item.characterAvatar || "https://placehold.co/100x100/181b24/94a3b8?text=" + encodeURIComponent(item.characterName[0]);
}

document.getElementById("prevShortBtn").onclick = () => { currentShortIndex--; renderCurrentShort(); };
document.getElementById("nextShortBtn").onclick = () => { currentShortIndex++; renderCurrentShort(); };

// Свайпи вгору/вниз для перемикання шортсів на смартфонах
const shortsPlayerCard = document.getElementById("shortsPlayerCard");
if (shortsPlayerCard) {
  let touchStartY = 0;
  shortsPlayerCard.addEventListener("touchstart", (e) => {
    touchStartY = e.changedTouches[0].screenY;
  }, { passive: true });
  shortsPlayerCard.addEventListener("touchend", (e) => {
    const diffY = touchStartY - e.changedTouches[0].screenY;
    if (Math.abs(diffY) > 50) {
      if (diffY > 0) currentShortIndex++;
      else currentShortIndex--;
      renderCurrentShort();
    }
  }, { passive: true });
}

document.getElementById("shortLikeBtn").onclick = async () => {
  const item = shortsList[currentShortIndex];
  if (!item) return;
  const res = await fetch(`/api/shorts/${item.id}/like`, { method: "POST" });
  if (res.ok) {
    const d = await res.json();
    item.likes = d.likes;
    document.getElementById("shortLikesCount").textContent = d.likes;
  }
};

document.getElementById("shortChatBtn").onclick = () => {
  const item = shortsList[currentShortIndex];
  const target = characters.find((c) => c.id === item?.characterId);
  if (target) { selectCharacter(target); document.querySelector('[data-tab="chatTab"]').click(); }
};

const modeGenBtn = document.getElementById("modeGenShortBtn");
const modeUploadBtn = document.getElementById("modeUploadShortBtn");
modeGenBtn.onclick = () => {
  modeGenBtn.style.borderColor = "var(--accent)"; modeUploadBtn.style.borderColor = "var(--border)";
  document.getElementById("shortAiModeBox").classList.remove("hidden");
  document.getElementById("shortUploadModeBox").classList.add("hidden");
  document.getElementById("uploadLocalShortBtn").classList.add("hidden");
};
modeUploadBtn.onclick = () => {
  modeUploadBtn.style.borderColor = "var(--accent)"; modeGenBtn.style.borderColor = "var(--border)";
  document.getElementById("shortUploadModeBox").classList.remove("hidden");
  document.getElementById("uploadLocalShortBtn").classList.remove("hidden");
  document.getElementById("shortAiModeBox").classList.add("hidden");
  document.getElementById("shortDraftBox").classList.add("hidden");
};

document.getElementById("shortLocalFileInput").addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  const box = document.getElementById("localShortPreviewBox");
  const vid = document.getElementById("localShortPreviewVideo");
  if (file) { vid.src = URL.createObjectURL(file); box.classList.remove("hidden"); }
  else { vid.src = ""; box.classList.add("hidden"); }
});

document.getElementById("genShortBtn").onclick = async () => {
  const charId = document.getElementById("shortCharSelect").value;
  const motion = document.getElementById("shortMotionPrompt").value.trim();
  const char = characters.find((c) => c.id === charId);
  if (!char || !motion) return alert("Оберіть персонажа та опишіть рух.");

  const btn = document.getElementById("genShortBtn");
  btn.disabled = true; btn.textContent = "Генеруємо відео (~40 сек)...";
  try {
    const initImg = document.getElementById("shortUseAvatar").checked && char.avatar ? char.avatar : null;
    draftShortVideoBase64 = await runSdNextVideo(`${char.appearancePrompt}, ${motion}, vertical video, cinematic`, initImg, 480, 832, 49);
    document.getElementById("shortDraftVideo").src = draftShortVideoBase64;
    document.getElementById("shortDraftBox").classList.remove("hidden");
  } catch (err) { alert(err.message); }
  finally { btn.disabled = false; btn.textContent = "Згенерувати Шортс (~40 сек)"; }
};

document.getElementById("publishShortBtn").onclick = async () => {
  if (!draftShortVideoBase64) return;
  const res = await fetch("/api/shorts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      characterId: document.getElementById("shortCharSelect").value,
      caption: document.getElementById("shortCaptionInput").value.trim(),
      videoBase64: draftShortVideoBase64,
      authorName: getUserProfile().name || "Анонім"
    })
  });
  if (res.ok) {
    draftShortVideoBase64 = null;
    document.getElementById("shortDraftBox").classList.add("hidden");
    document.getElementById("shortCaptionInput").value = "";
    currentShortIndex = 0;
    await loadShorts();
    alert("Шортс опубліковано!");
  }
};

document.getElementById("uploadLocalShortBtn").onclick = async () => {
  const file = document.getElementById("shortLocalFileInput").files?.[0];
  if (!file) return alert("Виберіть відеофайл із пристрою.");
  const formData = new FormData();
  formData.append("videoFile", file);
  formData.append("characterId", document.getElementById("shortCharSelect").value);
  formData.append("caption", document.getElementById("shortCaptionInput").value.trim());
  formData.append("authorName", getUserProfile().name || "Анонім");

  const btn = document.getElementById("uploadLocalShortBtn");
  btn.disabled = true; btn.textContent = "Завантаження...";
  try {
    const res = await fetch("/api/shorts/upload", { method: "POST", body: formData });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    document.getElementById("shortLocalFileInput").value = "";
    document.getElementById("localShortPreviewBox").classList.add("hidden");
    document.getElementById("shortCaptionInput").value = "";
    currentShortIndex = 0;
    await loadShorts();
    alert("Відео успішно завантажено в Шортси!");
  } catch (err) { alert(err.message); }
  finally { btn.disabled = false; btn.textContent = "Опублікувати завантажене відео"; }
};

// ==========================================
// 6. ПРОФІЛЬ КОРИСТУВАЧА ТА РЕКЛАМА/POPUP
// ==========================================
const prof = getUserProfile();
document.getElementById("userProfileName").value = prof.name;
document.getElementById("userProfileBio").value = prof.bio;
document.getElementById("saveProfileBtn").onclick = () => {
  localStorage.setItem("user_persona", JSON.stringify({
    name: document.getElementById("userProfileName").value.trim(),
    bio: document.getElementById("userProfileBio").value.trim()
  }));
  alert("Профіль збережено!");
};

async function initAdsAndPopup() {
  try {
    const { adTop, adSidebar, popup } = await (await fetch("/api/public-config")).json();
    if (adTop?.enabled && adTop.html) { const el = document.getElementById("adSlotTop"); el.innerHTML = adTop.html; el.classList.remove("hidden"); }
    if (adSidebar?.enabled && adSidebar.html) { const el = document.getElementById("adSlotSidebar"); el.innerHTML = adSidebar.html; el.classList.remove("hidden"); }
    if (popup?.enabled && !sessionStorage.getItem("popup_shown")) {
      setTimeout(() => {
        document.getElementById("popupTitle").textContent = popup.title || "";
        document.getElementById("popupText").textContent = popup.text || "";
        const btn = document.getElementById("popupBtn");
        btn.textContent = popup.buttonText || "Детальніше";
        btn.href = popup.buttonUrl || "#";
        if (popup.imageUrl) { const img = document.getElementById("popupImg"); img.src = popup.imageUrl; img.classList.remove("hidden"); }
        document.getElementById("promoPopupOverlay").classList.remove("hidden");
        sessionStorage.setItem("popup_shown", "1");
      }, (Number(popup.delaySec) || 5) * 1000);
    }
  } catch {}
}

document.getElementById("closePopupBtn").onclick = () => document.getElementById("promoPopupOverlay").classList.add("hidden");

// СТАРТ ЗАСТОСУНКУ
renderAgentMessages();
loadCharacters();
loadShorts();
initAdsAndPopup();
