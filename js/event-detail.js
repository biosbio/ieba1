(function () {
  'use strict';

  var host = document.getElementById('evento-detalhe');
  if (!host) { return; }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function phaseOf(item) {
    var value = String((item && (item.fase || item.status)) || '');
    return ['A realizar', 'Realizado', 'Cancelado', 'Arquivado'].filter(function (p) {
      return value.toLowerCase() === p.toLowerCase();
    })[0] || 'A realizar';
  }

  var id = new URLSearchParams(window.location.search).get('id');
  if (!id) {
    host.innerHTML = '<div class="note note-info">Nenhum evento foi selecionado. <a href="eventos.html">Voltar aos eventos</a>.</div>';
    return;
  }

  function seeded() {
    var seed = window.IEBA_SEED;
    if (!seed) { return null; }
    return (seed.events || []).concat(seed.ministryEvents || []).filter(function (x) { return x.id === id; })[0] || null;
  }

  function item(key) {
    var fb = window.IEBAFirebase;
    if (fb && fb.enabled && fb.data) {
      return fb.data.get('events', id).then(function (ev) { return ev || seeded(); }).catch(function () { return seeded(); });
    }
    var local = window.IEBAStore ? IEBAStore.all(key) : [];
    return Promise.resolve(local.filter(function (x) { return x.id === id; })[0] || seeded());
  }

  function render(ev) {
    if (!ev) {
      host.innerHTML = '<div class="note note-info">Informações gerais sobre este encontro estão disponíveis na agenda de eventos. <a href="eventos.html">Ver eventos</a>.</div>';
      return;
    }
    var ministry = ev.ministryId || ev.ministry || '';
    var status = phaseOf(ev);
    var scope = ev.general === false
      ? 'Visível apenas na página do ministério'
      : 'Publicado nos eventos gerais';
    var rows = [
      ['📅', 'Data de realização', ev.date || 'A confirmar'],
      ['🗓️', 'Data de publicação', ev.publishedAt || ev.createdAt || ev.published || 'A confirmar'],
      ['◷', 'Horário', ev.time || 'A confirmar'],
      ['📍', 'Local', ev.location || 'A confirmar'],
      ['👥', 'Organização', ministry || 'IEBA'],
      ['💰', 'Preço / participação', ev.price || 'A confirmar'],
      ['☎', 'Contacto', ev.contact || 'A confirmar'],
      ['ℹ️', 'Detalhes adicionais', ev.details || 'A confirmar'],
      ['🏷️', 'Estado', status],
      ['📢', 'Âmbito', scope]
    ];
    var ministryLink = /^[a-z-]+$/.test(ministry)
      ? '<a class="btn btn-outline-dark" href="../ministerios/' + encodeURIComponent(ministry) + '.html">Página do ministério</a>'
      : '';
    host.innerHTML =
      '<div class="grid grid-2" style="align-items:start">' +
        '<article class="ly-article">' +
          '<span class="badge ' + (/published|publicado|aprovado/i.test(status) ? 'badge-green' : 'badge-blue') + '">' + esc(status) + '</span>' +
          '<h2 style="margin-top:1rem">' + esc(ev.title || 'Evento') + '</h2>' +
          '<p class="lead">' + esc(ev.description || '') + '</p>' +
          (ev.details ? '<p>' + esc(ev.details) + '</p>' : '') +
          '<div class="hero-actions" style="margin-top:1.5rem">' +
            '<a class="btn btn-blue" href="eventos.html">Todos os eventos</a>' + ministryLink +
          '</div>' +
        '</article>' +
        '<div class="card"><div class="card-body"><h3>Detalhes</h3><ul class="contact-list">' +
          rows.map(function (r) {
            return '<li><span class="ico">' + r[0] + '</span><div><strong>' + esc(r[1]) + '</strong><span>' + esc(r[2]) + '</span></div></li>';
          }).join('') +
        '</ul></div></div>' +
      '</div>';
  }

  function load() {
    item('eventos').then(render).catch(function () {
      host.innerHTML = '<div class="note note-info">Não foi possível carregar os detalhes neste momento.</div>';
    });
  }

  var fb = window.IEBAFirebase;
  if (window.IEBA_FIREBASE_CONFIG && !(fb && fb.enabled)) {
    var handled = false;
    function go() { if (handled) { return; } handled = true; load(); }
    window.addEventListener('ieba:firebase-ready', go, { once: true });
    window.setTimeout(go, 6000);
  } else {
    load();
  }
})();
