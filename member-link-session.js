/* Isolated member-link state used when the ordinary app cannot start. */
(function(root) {
  'use strict';
  const groupId = 'member-link';
  const prefix = 'utacheck.member-cache:v1:';
  const arrayFields = ['members','songs','shows','pubNotes','sourceMemberNames','folderOrder','groupOrder'];
  const objectFields = ['memos','subs','gsubs','assignmentEdits','rosters','seen'];
  const stringFields = ['showId','srcGroup','memberSourceFocusShow','alertSeen','key'];
  const numberFields = ['setlistVer','pubAt','syncAt'];
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

  function source(value) {
    if (typeof value !== 'string' || !value) return '';
    try {
      const url = new URL(value);
      if (url.username || url.password) return '';
      const loopback = ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
      if (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) return '';
      if (url.hostname === 'gist.githubusercontent.com' && !url.port) {
        const path = url.pathname.match(/^\/([A-Za-z0-9_-]+)\/([0-9a-f]{5,40})\/raw\/(?:[0-9a-f]{6,40}\/)?(utacheck\.json)$/i);
        if (path) {
          url.pathname = '/' + path[1] + '/' + path[2] + '/raw/' + path[3];
          url.hash = '';
        }
      }
      return url.href;
    } catch (_) { return ''; }
  }

  function parse(hash) {
    if (typeof hash !== 'string' || !hash.startsWith('#g=')) return null;
    const invalid = {src:'',key:''};
    const encoded = hash.slice(3);
    if (!/^[\w+/-]+={0,2}$/.test(encoded)) return invalid;
    try {
      const bytes = Uint8Array.from(atob(encoded.replace(/-/g,'+').replace(/_/g,'/')), c=>c.charCodeAt(0));
      const text = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
      const link = text.trimStart().startsWith('{') ? JSON.parse(text) : {src:text};
      const src = source(link.src);
      if (!src || link.key != null && typeof link.key !== 'string') return invalid;
      return {src,key:link.key || ''};
    } catch (_) { return invalid; }
  }

  // Both directions use an allowlist. In particular, local notes, recordings,
  // credentials and original files are outside a member publication.
  function receivedFields(data) {
    if (!object(data) || !Array.isArray(data.songs) || !data.songs.length || !Array.isArray(data.shows)
        || !data.shows.length || !Array.isArray(data.members)
        || !data.songs.every(song=>object(song) && typeof song.id === 'string' && song.groupId === groupId && Array.isArray(song.lines))
        || !data.shows.every(show=>object(show) && typeof show.id === 'string')
        || !data.members.every(member=>object(member) && typeof member.id === 'string' && typeof member.name === 'string')) return null;
    const fields = {};
    for (const key of arrayFields) if (Array.isArray(data[key])) fields[key] = data[key];
    for (const key of objectFields) if (object(data[key])) fields[key] = data[key];
    for (const key of stringFields) if (typeof data[key] === 'string') fields[key] = data[key];
    for (const key of numberFields) if (Number.isFinite(data[key])) fields[key] = data[key];
    if (data.pubAlert === null || object(data.pubAlert)) fields.pubAlert = data.pubAlert;
    return fields;
  }

  function open(link, initialState, storage, codec) {
    const src = source(link?.src), cacheKey = prefix + src;
    // The caller supplies a fresh S0. Refuse to bootstrap from a loaded profile.
    if (!initialState || initialState.ghToken || initialState.bkGistId || initialState.recoveryDelivery
        || initialState.groups?.length || initialState.shows?.length || initialState.songs?.length || initialState.rsongs?.length
        || initialState.notes?.length || Object.keys(initialState.staffMemos || {}).length) throw new TypeError('Expected fresh member state');
    const state = JSON.parse(JSON.stringify(initialState));
    const group = {id:groupId,name:'',src};
    Object.assign(state,{viewer:true,autoPub:false,recMode:false,groupId,groups:[group],src,linkSrc:src,key:''});
    let previous = null;
    if (src && storage) {
      try {
        previous = storage.getItem(cacheKey);
        if (previous) {
          const cache = JSON.parse(previous);
          let data = cache?.src === src ? cache.data : null;
          if (data && 'songLib' in data) {
            // An incomplete index must never silently replace missing lyrics with empty lines.
            const valid = codec && Array.isArray(data.songLib) && Array.isArray(data.songs) &&
              data.songs.every(song => Number.isInteger(song?.L) && song.L >= 0 && Array.isArray(data.songLib[song.L]));
            data = valid ? codec.unpack(data) : null;
          }
          const fields = receivedFields(data);
          if (fields) {
            Object.assign(state,fields);
            group.name = typeof cache.name === 'string' ? cache.name : state.srcGroup || '';
          }
        }
      } catch (_) { previous = null; }
    }
    if (typeof link?.key === 'string' && link.key) state.key = link.key;
    function save(current) {
      if (!src || !storage || current?.viewer !== true || current.src !== src || current.linkSrc !== src
          || current.groupId !== groupId || !Array.isArray(current.groups) || current.groups.length !== 1) return false;
      const currentGroup = current.groups[0];
      if (currentGroup?.id !== groupId || currentGroup.src !== src || currentGroup.gistId) return false;
      const data = receivedFields(current);
      if (!data) return false;
      try {
        const raw = JSON.stringify({src,name:currentGroup.name || '',data:codec ? codec.pack(data) : data});
        if (raw !== previous) {
          const stored = storage.getItem(cacheKey);
          if (stored && stored !== previous) {
            // An older tab can save its selected show after a newer tab received an update.
            let latest;
            try { latest = JSON.parse(stored); } catch (_) { /* Replace an unreadable cache. */ }
            if (latest?.src === src && Number.isFinite(latest.data?.setlistVer) &&
                Number.isFinite(data.setlistVer) && latest.data.setlistVer >= data.setlistVer) return false;
          }
          storage.setItem(cacheKey,raw);
        }
        previous = raw;
        return true;
      } catch (_) { return false; }
    }
    return {state,save};
  }

  const api = Object.freeze({parse,open});
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MemberLinkSession = api;
})(globalThis);
