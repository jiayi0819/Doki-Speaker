let activeChapter = null;
const chapterId = new URLSearchParams(window.location.search).get('chapter');
const gameCard = document.querySelector('#game-card');
const gameLoading = document.querySelector('#game-loading');
const chapterLoadError = document.querySelector('#chapter-load-error');
const passageElement = document.querySelector('#passage');
const button = document.querySelector('#listen-button');
const buttonLabel = document.querySelector('#button-label');
const micIcon = document.querySelector('.mic-icon');
const retryButton = document.querySelector('#retry-button');
const menuButton = document.querySelector('#menu-button');
const feedback = document.querySelector('#feedback');
const spokenCount = document.querySelector('#spoken-count');
const totalCount = document.querySelector('#total-count');
const progressFill = document.querySelector('#progress-fill');
const speechProgress = document.querySelector('#speech-progress');
const readingMeta = document.querySelector('#reading-meta');
const chapterNumber = document.querySelector('#chapter-number');
const chapterTitle = document.querySelector('#chapter-title');
const chapterSetting = document.querySelector('#chapter-setting');
const readingTime = document.querySelector('#reading-time');
const readingDifficulty = document.querySelector('#reading-difficulty');
const characterStage = document.querySelector('.character-stage');
const dialogueLine = document.querySelector('#dialogue-line');
const dialogueSpeaker = document.querySelector('#dialogue-speaker');
const scoreDisplay = document.querySelector('#score-display');
const scoreLabel = document.querySelector('#score-label');
const tip = document.querySelector('#tip');
const characterFace = document.querySelector('#character-face');

const wordElements = [];
let listening = false;
let recognizedText = '';
let confirmedWordCount = 0;
let silenceTimer;
let currentSession = null;
let pendingStart = false;
let mode = 'dialogue';
let openingDialogueIndex = 0;
let onDialogueDone = null;
let dialogueEnded = false;

function renderChapter(chapter) {
  chapterNumber.textContent = `Chapter ${chapter.number}:`;
  chapterTitle.textContent = chapter.title;
  chapterSetting.textContent = chapter.setting;
  document.title = `doki speaker — Chapter ${chapter.number}`;
  characterStage.style.setProperty('--chapter-background', `url("${chapter.backgroundImage}")`);
  characterFace.textContent = chapter.characters.codex.idleFace;
  readingTime.textContent = String(chapter.speechText.estimatedSeconds);
  readingDifficulty.textContent = chapter.speechText.difficulty;
  passageElement.replaceChildren();
  wordElements.length = 0;

  const parts = chapter.speechText.text.match(/[\p{L}\p{N}’'-]+|[^\p{L}\p{N}’'-]+/gu) ?? [];
  for (const part of parts) {
    if (/^[\p{L}\p{N}’'-]+$/u.test(part)) {
      const span = document.createElement('span');
      span.className = 'word';
      span.textContent = part;
      passageElement.append(span);
      wordElements.push(span);
    } else {
      passageElement.append(document.createTextNode(part));
    }
  }
  totalCount.textContent = String(wordElements.length);
}

function showDialogue(line, after = null, allowRetry = false, scorePercent = null) {
  const speaker = activeChapter.characters[line.speaker];
  mode = 'dialogue';
  dialogueEnded = line.ending === true;
  document.body.classList.add('dialogue-active');
  onDialogueDone = after;
  passageElement.hidden = true;
  dialogueLine.hidden = false;
  dialogueSpeaker.hidden = false;
  dialogueSpeaker.textContent = speaker?.name ?? line.speaker;
  dialogueLine.textContent = line.text;
  characterFace.textContent = line.face ?? speaker?.idleFace ?? activeChapter.characters.codex.idleFace;
  scoreDisplay.hidden = scorePercent === null;
  scoreDisplay.classList.toggle('perfect', scorePercent === 100);
  if (scorePercent !== null) scoreLabel.textContent = `Score: ${scorePercent}%`;
  speechProgress.hidden = true;
  readingMeta.hidden = true;
  feedback.hidden = true;
  tip.innerHTML = '<span aria-hidden="true">✦</span> Click anywhere, press Enter or Space, or choose Continue';
  button.classList.remove('is-listening');
  button.setAttribute('aria-pressed', 'false');
  button.hidden = dialogueEnded;
  micIcon.hidden = true;
  buttonLabel.textContent = 'Continue';
  retryButton.hidden = !allowRetry;
  menuButton.hidden = !dialogueEnded;
}

function showReadingPanel() {
  mode = 'speaking';
  dialogueEnded = false;
  document.body.classList.remove('dialogue-active');
  dialogueLine.hidden = true;
  dialogueSpeaker.hidden = true;
  scoreDisplay.hidden = true;
  passageElement.hidden = false;
  speechProgress.hidden = false;
  readingMeta.hidden = false;
  characterFace.textContent = activeChapter.characters.codex.idleFace;
  wordElements.forEach((element) => element.classList.remove('correct', 'incorrect'));
  spokenCount.textContent = '0';
  progressFill.style.width = '0%';
  feedback.hidden = false;
  feedback.textContent = 'Ready when you are ✨';
  tip.innerHTML = '<span aria-hidden="true">✦</span> Press Enter or Space to start or stop. Press Stop reading when you’re done.';
  buttonLabel.textContent = 'Start reading';
  micIcon.hidden = false;
  retryButton.hidden = true;
  menuButton.hidden = true;
  button.hidden = false;
}

function advanceDialogue() {
  if (mode !== 'dialogue' || dialogueEnded) return;
  if (onDialogueDone) {
    const done = onDialogueDone;
    onDialogueDone = null;
    done();
    return;
  }
  openingDialogueIndex++;
  if (openingDialogueIndex < activeChapter.dialogue.opening.length) {
    showDialogue(activeChapter.dialogue.opening[openingDialogueIndex]);
  } else {
    showReadingPanel();
  }
}

function showChapterWrapUp(index = 0) {
  const lines = activeChapter.dialogue.afterReading;
  if (index < lines.length) {
    showDialogue(lines[index], () => showChapterWrapUp(index + 1));
  } else {
    showDialogue(activeChapter.dialogue.chapterComplete);
  }
}

function getGrade(correct, total) {
  const percent = total ? Math.round((correct / total) * 100) : 0;
  const response = activeChapter.performanceResponses.find((tier) => percent >= tier.min && percent <= tier.max);
  return { percent, ...response };
}

function finishReading(text, confirmedCount = normalize(text).length) {
  renderResult(text, true, confirmedCount);
  const correct = wordElements.filter((element) => element.classList.contains('correct')).length;
  const grade = getGrade(correct, wordElements.length);
  const responseText = !text.trim() ? `I didn’t catch any words. ${grade.text}` : grade.text;
  const line = {
    speaker: activeChapter.performanceSpeaker,
    text: responseText,
    face: grade.face,
  };
  showDialogue(line, () => showChapterWrapUp(), true, grade.percent);
}

function finishCurrentAttempt(session = currentSession) {
  if (!listening || !session || session !== currentSession || session.finalized) return;
  clearTimeout(silenceTimer);
  const finalText = recognizedText;
  const finalConfirmedCount = confirmedWordCount;
  session.finalized = true;
  setListening(false);
  try { session.recognition.stop(); } catch { /* The recognizer may already be stopping. */ }
  finishReading(finalText, finalConfirmedCount);
}

function normalize(text) {
  return text.toLocaleLowerCase().replace(/[’]/g, "'").replace(/[^\p{L}\p{N}']+/gu, ' ').trim().split(/\s+/).filter(Boolean);
}

function alignWords(expected, heard) {
  const rows = expected.length + 1;
  const cols = heard.length + 1;
  const cost = Array.from({ length: rows }, () => Array(cols).fill(0));
  const step = Array.from({ length: rows }, () => Array(cols).fill(''));

  for (let i = 1; i < rows; i++) { cost[i][0] = i; step[i][0] = 'skip'; }
  for (let j = 1; j < cols; j++) { cost[0][j] = j; step[0][j] = 'extra'; }
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const same = expected[i - 1] === heard[j - 1];
      const options = [
        [cost[i - 1][j - 1] + (same ? 0 : 1), 'pair'],
        [cost[i - 1][j] + 1, 'skip'],
        [cost[i][j - 1] + 1, 'extra'],
      ];
      [cost[i][j], step[i][j]] = options.reduce((best, item) => item[0] < best[0] ? item : best);
    }
  }

  const pairs = [];
  const skipped = [];
  let i = expected.length;
  let j = heard.length;
  while (i > 0 || j > 0) {
    const move = step[i][j];
    if (move === 'pair') {
      pairs.push({ expectedIndex: i - 1, heardIndex: j - 1 });
      i--;
      j--;
    } else if (move === 'skip') {
      skipped.push(i - 1);
      i--;
    } else if (move === 'extra') {
      j--;
    } else break;
  }
  return { pairs: pairs.reverse(), skipped };
}

function renderResult(text, complete = false, confirmedCount = normalize(text).length) {
  const expected = wordElements.map((element) => normalize(element.textContent)[0]);
  const heard = normalize(text);
  const { pairs, skipped } = alignWords(expected, heard);
  const statuses = Array(expected.length).fill(null);
  for (const { expectedIndex, heardIndex } of pairs) {
    if (expected[expectedIndex] === heard[heardIndex]) statuses[expectedIndex] = 'correct';
    else if (heardIndex < confirmedCount) statuses[expectedIndex] = 'incorrect';
  }
  for (const index of skipped) {
    const laterConfirmedWord = pairs.some((pair) => pair.expectedIndex > index && pair.heardIndex < confirmedCount);
    if (laterConfirmedWord) statuses[index] = 'incorrect';
  }

  let correct = 0;
  wordElements.forEach((element, index) => {
    const isCorrect = statuses[index] === 'correct';
    element.classList.toggle('correct', isCorrect);
    element.classList.toggle('incorrect', statuses[index] === 'incorrect');
    if (isCorrect) correct++;
  });
  spokenCount.textContent = String(correct);
  progressFill.style.width = `${(correct / wordElements.length) * 100}%`;
  if (complete) {
    feedback.textContent = correct === wordElements.length ? 'Lovely reading! You got every word ✨' : `You got ${correct} of ${wordElements.length} words. Give it another try ✨`;
  }
}

function setListening(active) {
  listening = active;
  button.classList.toggle('is-listening', active);
  button.setAttribute('aria-pressed', String(active));
  buttonLabel.textContent = active ? 'Stop reading' : 'Start reading';
  if (active) {
    characterFace.textContent = activeChapter.characters.codex.listeningFace;
  }
}

function startRecognitionSession(retryStart = false) {
  if (currentSession && !currentSession.ended) {
    pendingStart = true;
    feedback.textContent = 'Getting the microphone ready…';
    return;
  }
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    feedback.textContent = 'Speech recognition is not available in this browser. Try a recent version of Chrome or Edge.';
    return;
  }

  recognizedText = '';
  confirmedWordCount = 0;
  wordElements.forEach((element) => element.classList.remove('correct', 'incorrect'));
  spokenCount.textContent = '0';
  progressFill.style.width = '0%';
  feedback.textContent = 'Listening… Take your time.';

  const instance = new SpeechRecognition();
  const session = { recognition: instance, finalized: false, ended: false };
  currentSession = session;
  instance.lang = 'en-US';
  instance.continuous = true;
  instance.interimResults = true;
  instance.onspeechstart = () => {
    if (currentSession === session && !session.finalized) clearTimeout(silenceTimer);
  };
  instance.onspeechend = () => {
    if (currentSession !== session || session.finalized || !listening) return;
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => finishCurrentAttempt(session), 2400);
  };
  instance.onresult = (event) => {
    if (currentSession !== session || session.finalized || !listening || mode !== 'speaking') return;
    clearTimeout(silenceTimer);
    const results = Array.from(event.results);
    recognizedText = results.map((result) => result[0].transcript).join(' ');
    confirmedWordCount = normalize(results.filter((result) => result.isFinal).map((result) => result[0].transcript).join(' ')).length;
    renderResult(recognizedText, false, confirmedWordCount);
    feedback.textContent = `I heard: “${recognizedText}”`;
    silenceTimer = setTimeout(() => finishCurrentAttempt(session), 2400);
  };
  instance.onerror = (event) => {
    if (currentSession !== session || session.finalized || !listening) return;
    clearTimeout(silenceTimer);
    session.finalized = true;
    setListening(false);
    characterFace.textContent = activeChapter.characters.codex.errorFace;
    feedback.textContent = event.error === 'not-allowed'
      ? 'Microphone access is blocked. Allow it in your browser settings, then try again.'
      : 'I couldn’t hear that clearly. Please try again.';
  };
  instance.onend = () => {
    if (currentSession !== session) return;
    clearTimeout(silenceTimer);
    session.ended = true;
    currentSession = null;
    if (!session.finalized && listening) {
      session.finalized = true;
      const finalText = recognizedText;
      const finalConfirmedCount = confirmedWordCount;
      setListening(false);
      finishReading(finalText, finalConfirmedCount);
    }
    if (pendingStart) {
      pendingStart = false;
      if (mode === 'speaking') startRecognitionSession();
    }
  };
  setListening(true);
  try {
    instance.start();
  } catch (error) {
    session.finalized = true;
    session.ended = true;
    if (currentSession === session) currentSession = null;
    setListening(false);
    if (error.name === 'InvalidStateError' && !retryStart) {
      feedback.textContent = 'Resetting the microphone…';
      window.setTimeout(() => {
        if (mode === 'speaking' && !listening && !currentSession) startRecognitionSession(true);
      }, 300);
    } else {
      feedback.textContent = 'The microphone could not start. Please try again.';
    }
  }
}

button.addEventListener('click', () => {
  if (mode === 'dialogue') {
    advanceDialogue();
    return;
  }
  if (listening) {
    finishCurrentAttempt();
    return;
  }
  startRecognitionSession();
});

retryButton.addEventListener('click', () => {
  onDialogueDone = null;
  showReadingPanel();
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' && event.code !== 'Space') return;
  if (event.target.closest('button, a, input, textarea, select')) return;
  if (mode === 'dialogue') {
    if (dialogueEnded) return;
    event.preventDefault();
    advanceDialogue();
  } else {
    event.preventDefault();
    button.click();
  }
});

document.addEventListener('click', (event) => {
  if (mode === 'dialogue' && !dialogueEnded && !event.target.closest('button, a')) advanceDialogue();
});

async function loadSelectedChapter() {
  try {
    if (!chapterId) throw new Error('No chapter was selected.');
    const manifestResponse = await fetch('chapters/index.json');
    if (!manifestResponse.ok) throw new Error('The chapter list could not be loaded.');
    const manifest = await manifestResponse.json();
    const entry = manifest.chapters.find((item) => item.id === chapterId);
    if (!entry) throw new Error('That chapter is not in the chapter list.');

    const chapterResponse = await fetch(entry.file);
    if (!chapterResponse.ok) throw new Error('The chapter file could not be loaded.');
    activeChapter = await chapterResponse.json();
    openingDialogueIndex = 0;
    renderChapter(activeChapter);
    document.querySelector('#chapter-footer').textContent = `${activeChapter.setting} · CHAPTER ${activeChapter.number}`;
    gameLoading.hidden = true;
    gameCard.hidden = false;
    showDialogue(activeChapter.dialogue.opening[openingDialogueIndex]);
  } catch (error) {
    gameLoading.hidden = true;
    chapterLoadError.hidden = false;
    chapterLoadError.querySelector('p').textContent = `${error.message} Return to the chapter menu and try again.`;
  }
}

loadSelectedChapter();
