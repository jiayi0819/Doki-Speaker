const chapterListElement = document.querySelector('#chapter-list');
const menuStatus = document.querySelector('#menu-status');

function createChapterCard(chapter) {
  const card = document.createElement('a');
  card.className = 'chapter-card';
  card.href = `game.html?chapter=${encodeURIComponent(chapter.id)}`;
  card.setAttribute('aria-label', `Open Chapter ${chapter.number}: ${chapter.title}`);

  const artwork = document.createElement('div');
  artwork.className = 'chapter-card-art';
  artwork.style.backgroundImage = `linear-gradient(180deg, rgba(39,27,38,.02), rgba(39,27,38,.15)), url("${chapter.backgroundImage}")`;
  artwork.setAttribute('role', 'img');
  artwork.setAttribute('aria-label', `${chapter.setting} scene`);

  const details = document.createElement('div');
  details.className = 'chapter-card-details';

  const chapterNumber = document.createElement('span');
  chapterNumber.className = 'chapter-card-number';
  chapterNumber.textContent = `CHAPTER ${chapter.number}`;

  const title = document.createElement('h2');
  title.className = 'chapter-card-title';
  title.textContent = chapter.title;

  const setting = document.createElement('p');
  setting.className = 'chapter-card-setting';
  setting.textContent = chapter.setting;

  const difficulty = document.createElement('div');
  difficulty.className = 'chapter-card-difficulty';
  const difficultyLabel = document.createElement('span');
  difficultyLabel.className = 'difficulty-label';
  difficultyLabel.textContent = chapter.difficulty.label;

  const stars = document.createElement('span');
  stars.className = 'difficulty-stars';
  stars.textContent = `${'★'.repeat(chapter.difficulty.stars)}${'☆'.repeat(5 - chapter.difficulty.stars)}`;
  stars.setAttribute('aria-label', `${chapter.difficulty.stars} out of 5 stars`);

  const launch = document.createElement('span');
  launch.className = 'chapter-card-launch';
  launch.textContent = 'Read this chapter';

  difficulty.append(difficultyLabel, stars);
  details.append(chapterNumber, title, setting, difficulty, launch);
  card.append(artwork, details);
  return card;
}

async function loadChapters() {
  const manifestResponse = await fetch('chapters/index.json');
  if (!manifestResponse.ok) throw new Error('Could not load the chapter list.');
  const manifest = await manifestResponse.json();
  const chapters = await Promise.all(manifest.chapters.map(async (entry) => {
    const response = await fetch(entry.file);
    if (!response.ok) throw new Error(`Could not load ${entry.file}.`);
    return response.json();
  }));

  chapterListElement.replaceChildren(...chapters.map(createChapterCard));
  menuStatus.hidden = chapters.length > 0;
  if (!chapters.length) menuStatus.textContent = 'No chapters have been added yet.';
}

loadChapters().catch((error) => {
  menuStatus.textContent = `${error.message} Make sure you opened the game through Live Server.`;
  menuStatus.classList.add('error');
});
