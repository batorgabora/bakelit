/* ============================================================
   SEARCH — text box at the top of the navbar
   narrows the album list (title, artist, label, year or song) and the
   artist / year / label lists, highlighting what matches, so you can
   jump to a filter view or straight to a song.
   works on top of the active filters: it only hides what is already
   in the lists, it never brings back filtered-out albums.
   ignores capitals. a plain letter also finds its accented versions (o → ó ö ő),
   an accented letter only finds itself (ö ≠ o, ö ≠ ő). loaded last, after filters.js
   (updateAlbumList calls applySearch)
   ============================================================ */

const searchInput = document.getElementById('search');

/* one letter without its accent: "ő" → "o", "o" stays "o" */
function baseLetter(ch) {
    return ch.normalize('NFD').replace(/[̀-ͯ]/g, '') || ch;
}

/* text ready to be searched: its letters in lowercase, and the same letters without accents */
function prepare(text) {
    const letters = Array.from((text || '').toLowerCase().normalize('NFC'));
    return { letters, bases: letters.map(baseLetter) };
}

/* what's typed, ready to compare: its letters, and which of them are plain (no accent) */
function prepareQuery(text) {
    const letters = Array.from(text.trim().toLowerCase().normalize('NFC'));
    return { letters, plain: letters.map(ch => baseLetter(ch) === ch) };
}

/* does the text contain what's typed (exact = is it exactly that)?
   letter by letter: a plain typed letter matches the same letter with or without an accent,
   an accented typed letter only matches that exact letter */
function contains(text, query, exact = false) {
    const { letters, bases } = text;
    const typed = query.letters;
    const lastStart = exact ? 0 : letters.length - typed.length;
    if (exact && letters.length !== typed.length) return false;
    for (let i = 0; i <= lastStart; i++) {
        let ok = true;
        for (let j = 0; j < typed.length && ok; j++) {
            ok = letters[i + j] === typed[j] || (query.plain[j] && bases[i + j] === typed[j]);
        }
        if (ok) return true;
    }
    return false;
}

/* everything searchable about every album, prepared once at load */
const albumSearch = {};
document.querySelectorAll('.cover').forEach(cover => {
    const tracks = cover.dataset.tracks ? cover.dataset.tracks.split(',').map(t => t.trim()) : [];
    albumSearch[cover.dataset.title] = {
        cover,
        artists: cover.dataset.artist.split('&').map(a => a.trim()),
        year: cover.dataset.year,
        label: cover.dataset.label,
        tracks,
        info: [cover.dataset.title, cover.dataset.artist, cover.dataset.label, cover.dataset.year].map(prepare),
        songs: tracks.map(prepare)
    };
});

/* what a filter link stands for: data-band, data-year or data-label ('' for the "all" links) */
function filterValue(link) {
    return link.dataset.band ?? link.dataset.year ?? link.dataset.label ?? '';
}

/* hide what doesn't match what's typed, highlight what does (empty box = show everything) */
function applySearch() {
    const query = prepareQuery(searchInput.value);
    const searching = query.letters.length > 0;
    const related = new Set(); /* "band:…", "year:…", "label:…" of every matching album */

    /* album list: title, artist, label, year or one of its songs */
    albums.querySelectorAll('a').forEach(link => {
        const album = albumSearch[link.textContent];
        delete link.dataset.song;
        delete link.dataset.songIndex;
        if (!searching || !album) {
            link.style.display = '';
            return;
        }

        const infoMatch = album.info.some(text => contains(text, query));
        const songIndex = album.songs.findIndex(song => contains(song, query));
        const match = infoMatch || songIndex !== -1;
        link.style.display = match ? '' : 'none';
        if (!match) return;

        /* found only through a song: show the song after the title, clicking it plays that song */
        if (!infoMatch) {
            link.dataset.song = album.tracks[songIndex];
            link.dataset.songIndex = songIndex;
        }
        album.artists.forEach(artist => related.add('band:' + artist));
        related.add('year:' + album.year);
        related.add('label:' + album.label);
    });

    /* artist / year / label lists: what contains the typed text plus the artist, year and label
       of every matching album, all highlighted. the rest hides, so do the "all" links,
       and a whole list hides when nothing in it matches */
    [['bands', 'band'], ['years', 'year'], ['labels', 'label']].forEach(([id, kind]) => {
        const list = document.getElementById(id);
        let anyMatch = false;
        list.querySelectorAll('a').forEach(link => {
            const value = link.dataset[kind] ?? '';
            const match = !searching || (value !== '' && (contains(prepare(value), query) || related.has(kind + ':' + value)));
            link.style.display = match ? '' : 'none';
            link.classList.toggle('search-match', searching && match);
            if (match) anyMatch = true;
        });
        list.style.display = anyMatch ? '' : 'none';
    });
}

searchInput.addEventListener('input', applySearch);

/* enter goes to the best match, in this order:
   typed an artist, year or label exactly ("1973", "harvest") → its filter view
   an album title matches ("the wall") → open that album
   a song matches ("brain damage") → open its album and play that song
   part of an artist, year or label ("harv", "floyd") → its filter view */
function enterSearch() {
    const query = prepareQuery(searchInput.value);
    if (!query.letters.length) return;
    const shown = selector => [...document.querySelectorAll(selector)].filter(a => a.style.display !== 'none');
    const filters = shown('#bands a, #years a, #labels a');
    const albumLinks = shown('#albums a');

    const exact = filters.find(a => contains(prepare(filterValue(a)), query, true));
    const byTitle = albumLinks.find(a => contains(prepare(a.textContent), query));
    const bySong = albumLinks.find(a => a.dataset.songIndex !== undefined);
    const byFilter = filters.find(a => contains(prepare(filterValue(a)), query));
    const target = exact || byTitle || bySong || byFilter || albumLinks[0];
    if (target) target.click(); /* same as clicking it by hand */
}

/* keys typed here stay here: otherwise space would pause the music, the arrows skip songs,
   S toggle shuffle and I switch to light mode while you type.
   enter goes to the best match, escape empties the box */
searchInput.addEventListener('keydown', (e) => {
    e.stopPropagation();

    if (e.key === 'Enter') enterSearch();

    if (e.key === 'Escape') {
        searchInput.value = '';
        applySearch();
        searchInput.blur();
    }
});

/* clicking an artist / year / label (by hand or with enter) turns its filter on,
   so the box empties to bring all the lists back, keeping the clicked link where it was.
   true = "capture": this runs before the filter click in filters.js, so the lists are back
   at full length first and the navbar has room to scroll when the filter shortens the album list */
['bands', 'years', 'labels'].forEach(id => {
    document.getElementById(id).addEventListener('click', (e) => {
        const link = e.target.closest('a');
        if (!link || !searchInput.value) return;
        keepInPlace(link, () => {   /* filters.js */
            searchInput.value = '';
            applySearch();
        });
    }, true);
});

/* an album found through a song: open it and play that song instead of the first one.
   true = "capture": runs before the link's own click (navbar.js / filters.js), which is skipped */
albums.addEventListener('click', (e) => {
    const link = e.target.closest('a');
    if (!link || link.dataset.songIndex === undefined) return;
    e.stopPropagation();

    const album = albumSearch[link.textContent];
    const index = Number(link.dataset.songIndex);
    const alreadyLoaded = currentAlbumTitle === link.textContent;

    album.cover.click();    /* opens the overlay; a different album starts loading (overlay.js) */
    trackIndex = index;     /* ...and plays this song instead of the first once its lyrics are in */
    if (alreadyLoaded) playTrack(index); /* same album: nothing is loading, so play it now */
}, true);

/* closing the navbar (lines button or clicking outside) empties the search, like the filters */
new MutationObserver(() => {
    if (navbar.style.display === 'none' && searchInput.value) {
        searchInput.value = '';
        applySearch();
    }
}).observe(navbar, { attributes: true, attributeFilter: ['style'] });