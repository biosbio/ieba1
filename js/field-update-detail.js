(function () {
  'use strict';

  var host = document.getElementById('field-update-detail');
  if (!host) { return; }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  var id = new URLSearchParams(window.location.search).get('id');
  if (!id) {
    host.innerHTML = '<div class="note note-info">Selecione uma atualização na página do campo missionário. <a href="campos-missionarios.html">Ver campos</a>.</div>';
    return;
  }

  function seeded() {
    var seed = window.IEBA_SEED;
    if (!seed) { return null; }
    return (seed.fieldUpdates || []).filter(function (x) { return x.id === id; })[0] || null;
  }

  function load() {
    var fb = window.IEBAFirebase;
    var request;
    if (fb && fb.enabled && fb.data) {
      request = fb.data.get('fieldUpdates', id).then(function (item) { return item || seeded(); }).catch(function () { return seeded(); });
    } else {
      var local = window.IEBAStore ? IEBAStore.all('fieldUpdates') : [];
      request = Promise.resolve(local.filter(function (x) { return x.id === id; })[0] || seeded());
    }
    request.then(function (item) {
      if (!item) {
        host.innerHTML = '<div class="note note-info">Informações gerais sobre este campo estão disponíveis na página de campos missionários. <a href="campos-missionarios.html">Ver campos</a>.</div>';
        return;
      }
      var fieldName = item.fieldName || item.field || 'Campo missionário';
      host.innerHTML =
        '<div class="grid grid-2" style="align-items:start">' +
          '<article class="ly-article">' +
            '<span class="badge badge-blue">' + esc(fieldName) + '</span>' +
            '<h2 style="margin-top:1rem">' + esc(item.title || 'Atualização do campo') + '</h2>' +
            '<p class="lead">' + esc(item.summary || '') + '</p>' +
            '<p>' + esc(item.details || '') + '</p>' +
            '<div class="hero-actions" style="margin-top:1.5rem">' +
              '<a class="btn btn-blue" href="campo-' + encodeURIComponent(item.field || '') + '.html">Voltar ao campo</a>' +
              '<a class="btn btn-outline-dark" href="campos-missionarios.html">Todos os campos</a>' +
            '</div>' +
          '</article>' +
          '<div class="card"><div class="card-body"><h3>Detalhes da publicação</h3><ul class="contact-list">' +
            '<li><span class="ico">🌍</span><div><strong>Campo</strong><span>' + esc(fieldName) + '</span></div></li>' +
            '<li><span class="ico">📅</span><div><strong>Data</strong><span>' + esc(item.date || '') + '</span></div></li>' +
            '<li><span class="ico">🗓️</span><div><strong>Data de publicação</strong><span>' + esc(item.publishedAt || item.createdAt || '') + '</span></div></li>' +
            '<li><span class="ico">✍️</span><div><strong>Origem</strong><span>' + esc(item.author || 'Departamento de Missões') + '</span></div></li>' +
            '<li><span class="ico">🏷️</span><div><strong>Estado</strong><span>' + esc(item.status || 'published') + '</span></div></li>' +
            '<li><span class="ico">✅</span><div><strong>Aprovado por</strong><span>' + esc(item.approvedBy === 'admin' ? 'Administrador geral' : (item.approvedBy || 'Administração IEBA')) + '</span></div></li>' +
          '</ul></div></div>' +
        '</div>';
    }).catch(function () {
      host.innerHTML = '<div class="note note-info">Não foi possível carregar a publicação neste momento. <a href="campos-missionarios.html">Ver campos</a>.</div>';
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
