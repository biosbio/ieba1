(function () {
  'use strict';

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  var COLLECTIONS = {
    eventos: 'events',
    atividades: 'activities',
    comunicados: 'announcements',
    utilizadores: 'users',
    midia: 'media',
    notificacoes: 'notifications',
    subscritores: 'subscribers',
    pedidos: 'prayerRequests',
    ministryEvents: 'events',
    'eventos-proximos': 'events',
    cultos: 'services', ministerios: 'ministries', projetos: 'projects',
    contactos: 'contactMessages', doacoes: 'donations', auditoria: 'auditLogs',
    fieldUpdates: 'fieldUpdates'
  };

  function localItems(key) { return window.IEBAStore ? IEBAStore.all(key) : []; }

  function isPublished(item) {
    if (!item || item.visible === false) { return false; }
    if (!item.status) { return true; }
    return ['published', 'publicado', 'aprovado', 'Publicado', 'Ativo'].indexOf(item.status) !== -1;
  }

  function phaseOf(item) {
    var value = String((item && (item.fase || item.status)) || '');
    var found = ['A realizar', 'Realizado', 'Cancelado', 'Arquivado'].filter(function (p) {
      return value.toLowerCase() === p.toLowerCase();
    })[0];
    return found || 'A realizar';
  }

  function byPublished(a, b) {
    var x = a.publishedAt || a.createdAt || '';
    var y = b.publishedAt || b.createdAt || '';
    return x === y ? 0 : (x > y ? -1 : 1);
  }

  function imageBlock(item, variant) {
    if (!item || !item.image) { return ''; }
    return '<div class="thumb ' + (variant || '') + '"><img src="' + esc(item.image) + '" alt="" loading="lazy" onerror="this.parentElement.remove()"></div>';
  }

  function newsHref(item) {
    var id = String(item.id || '').replace(/^pub-news-/, '');
    if (/^[\w-]+$/.test(id) && window.IEBA_SEED && window.IEBA_SEED.announcements &&
        window.IEBA_SEED.announcements.some(function (n) { return n.id === item.id; })) {
      var base = location.pathname.indexOf('/comunicacao/') !== -1 ? '' : 'comunicacao/';
      return base + 'noticia-' + encodeURIComponent(id) + '.html';
    }
    return location.pathname.indexOf('/comunicacao/') !== -1 ? 'noticias.html' : 'comunicacao/noticias.html';
  }

  function detailHref(item) {
    var path = location.pathname;
    var base = 'eventos/';
    if (path.indexOf('/eventos/') !== -1) { base = ''; }
    else if (path.replace(/[^/]/g, '').length > 1) { base = '../eventos/'; }
    return base + 'evento-detalhe.html?id=' + encodeURIComponent(item.id);
  }

  function seedFor(key) {
    var seed = window.IEBA_SEED;
    if (!seed) { return []; }
    if (key === 'ministryEvents') { return (seed.ministryEvents || []).slice(); }
    if (key === 'eventos') { return (seed.events || []).concat(seed.ministryEvents || []).slice(); }
    var collection = COLLECTIONS[key] || key;
    return (seed[collection] || seed[key] || []).slice();
  }

  function normalizeItems(key, items) {
    if (key !== 'pedidos' || !items) { return items; }
    return items.map(function (item) {
      return item.status === 'Lido' ? Object.assign({}, item, { status: 'Recebido' }) : item;
    });
  }

  function loadItems(key) {
    var fb = window.IEBAFirebase;
    var collection = COLLECTIONS[key] || key;
    if (window.IEBA_FIREBASE_CONFIG && !(fb && fb.enabled && fb.data)) {
      return new Promise(function (resolve) {
        var handled = false;
        function go() { if (handled) { return; } handled = true; resolve(loadItems(key)); }
        window.addEventListener('ieba:firebase-ready', go, { once: true });
        window.setTimeout(go, 6000);
      });
    }
    if (fb && fb.enabled && fb.data) {
      return fb.data.list(collection).then(function (items) {
        return normalizeItems(key, items.length ? items : seedFor(key));
      }).catch(function () { return normalizeItems(key, seedFor(key)); });
    }
    return Promise.resolve(normalizeItems(key, localItems(key)));
  }

  function titleOf(item, key) {
    if (key === 'eventos' || key === 'ministryEvents') { return item.title || 'Evento'; }
    if (key === 'atividades') { return item.name || item.title || 'Atividade'; }
    if (key === 'comunicados') { return item.title || 'Comunicado'; }
    if (key === 'utilizadores') { return item.name || 'Utilizador'; }
    if (key === 'midia') { return item.title || 'Mídia'; }
    if (key === 'subscritores') { return item.name || item.email || 'Subscritor'; }
    if (key === 'notificacoes') { return item.title || 'Notificação'; }
    if (key === 'pedidos') { return item.name || 'Pedido anónimo'; }
    return item.title || item.name || 'Registo';
  }

  function detailOf(item, key) {
    if (key === 'eventos' || key === 'ministryEvents') { return [item.date, item.time, item.location, item.ministry, item.price].filter(Boolean).map(esc).join(' · '); }
    if (key === 'atividades') { return [item.day, item.time, item.ministry].filter(Boolean).map(esc).join(' · '); }
    if (key === 'comunicados') { return [item.date, String(item.text || '').slice(0, 70)].filter(Boolean).map(esc).join(' · '); }
    if (key === 'utilizadores') { return esc(item.email || '') + ' · ' + ((item.pages && item.pages.length) ? item.pages.length + ' página(s)' : 'Sem páginas'); }
    if (key === 'midia') { return [item.album, item.description].filter(Boolean).map(esc).join(' · '); }
    if (key === 'subscritores') { return [item.email, item.phone, item.channel, (item.topics || []).join(', ')].filter(Boolean).map(esc).join(' · '); }
    if (key === 'notificacoes') { return [item.topic, item.message].filter(Boolean).map(esc).join(' · '); }
    if (key === 'pedidos') { return [item.status, String(item.request || '').slice(0, 60)].filter(Boolean).map(esc).join(' · '); }
    return '';
  }

  function renderPublic() {
    document.querySelectorAll('[data-store-render]').forEach(function (host) {
      var key = host.getAttribute('data-store-render');
      loadItems(key).then(function (items) {
        items = items.filter(isPublished);
        if (host.getAttribute('data-public-scope') === 'geral') {
          items = items.filter(function (x) { return x.general !== false; }).sort(byPublished);
        }
        if (!items.length) {
          var section = host.closest('[data-store-section]');
          if (section) { section.classList.add('hide'); }
          return;
        }
        host.classList.add('grid', 'grid-3');
        host.innerHTML = items.map(function (item) {
          var isEvent = key === 'eventos';
          var isNews = key === 'comunicados';
          var inner = imageBlock(item, key === 'eventos' ? 'thumb-gold' : 'thumb-blue') + '<div class="card-body">' +
            '<h3 class="card-title">' + esc(titleOf(item, key)) + '</h3>' +
            '<p style="font-size:.86rem;color:var(--muted);margin:0">' + detailOf(item, key) + '</p>' +
            (isEvent ? '<span class="card-link">Ver detalhes →</span>' : '') +
            '</div>';
          if (isEvent || isNews) {
            return '<a class="card" href="' + (isEvent ? detailHref(item) : newsHref(item)) + '" style="color:inherit;text-decoration:none" data-search-row data-status="' + esc(item.status || '') + '">' + inner + '</a>';
          }
          return '<article class="card">' + inner + '</article>';
        }).join('');
      });
    });
  }

  function renderCarousel() {
    document.querySelectorAll('[data-store-carousel]').forEach(function (track) {
      var key = track.getAttribute('data-store-carousel');
      loadItems(key).then(function (items) {
        var featured = items.filter(function (x) { return x.featured === true && isPublished(x) && (key !== 'eventos' || x.general !== false); }).sort(byPublished);
        if (!featured.length) { return; }
        track.querySelectorAll('[data-firebase-card]').forEach(function (n) { n.remove(); });
        var cards = featured.map(function (item) {
          var isEvent = key === 'eventos';
          var href = isEvent ? detailHref(item) : newsHref(item);
          return '<a class="card" data-firebase-card href="' + href + '" style="color:inherit;text-decoration:none" data-slide>' +
            '<div class="thumb ' + (isEvent ? 'thumb-gold' : 'thumb-blue') + '">' +
            (item.image ? '<img src="' + esc(item.image) + '" alt="" loading="lazy" onerror="this.remove()">' : '') +
            '<span class="thumb-label">' + (isEvent ? 'Evento' : 'Comunicado') + '</span><span class="thumb-icon">✦</span></div>' +
            '<div class="card-body">' +
            '<h3 class="card-title">' + esc(titleOf(item, key)) + '</h3>' +
            '<p style="font-size:.9rem;color:var(--muted)">' + esc(String(item.description || item.text || '').slice(0, 130)) + '</p>' +
            '<p style="font-size:.82rem;color:var(--gold);font-weight:700;margin:0">' + esc(item.date || '') + '</p>' +
            '</div></a>';
        }).join('');
        track.insertAdjacentHTML('afterbegin', cards);
      });
    });
  }

  function renderAgenda() {
    document.querySelectorAll('[data-store-agenda]').forEach(function (list) {
      var key = list.getAttribute('data-store-agenda');
      loadItems(key).then(function (items) {
        list.querySelectorAll('[data-firebase-event]').forEach(function (n) { n.remove(); });
        items.filter(isPublished).filter(function (x) { return x.general !== false; }).sort(byPublished).forEach(function (item) {
          var status = phaseOf(item);
          var slug = status.toLowerCase().replace(/ /g, '-');
          var li = document.createElement('li');
          li.setAttribute('data-firebase-event', '');
          li.setAttribute('data-search-row', '');
          li.setAttribute('data-status', slug);
          li.setAttribute('data-filter-item', slug);
          li.innerHTML = '<span class="ag-day">' + esc(item.date || '') + '</span>' +
            '<span class="ag-name"><a href="' + detailHref(item) + '" style="color:inherit">' + esc(titleOf(item, key)) + '</a>' +
            '<small>' + esc([item.ministry, item.location].filter(Boolean).join(' · ')) + '</small></span>' +
            '<span class="ag-time">' + esc(status) + '</span>';
          list.appendChild(li);
        });
      });
    });
  }

  function renderMinistryEvents() {
    document.querySelectorAll('[data-store-ministry-events]').forEach(function (host) {
      var slug = host.getAttribute('data-store-ministry-events');
      loadItems('ministryEvents').then(function (items) {
        var own = items.filter(function (x) {
          return isPublished(x) && (x.ministryId || x.ministry) === slug;
        }).sort(byPublished);
        if (!own.length) {
          var section = host.closest('[data-store-section]');
          if (section) { section.classList.add('hide'); }
          return;
        }
        host.innerHTML = '<div class="grid grid-3">' + own.map(function (item) {
          return '<a class="card" href="' + detailHref(item) + '" style="color:inherit;text-decoration:none">' +
            '<div class="thumb thumb-gold">' + (item.image ? '<img src="' + esc(item.image) + '" alt="" loading="lazy" onerror="this.remove()">' : '') +
            '<span class="thumb-label">' + esc(slug) + '</span><span class="thumb-icon">✦</span></div>' +
            '<div class="card-body"><span class="badge badge-blue">' + esc(item.date || '') + '</span>' +
            '<h3 class="card-title" style="margin-top:.6rem">' + esc(titleOf(item, 'ministryEvents')) + '</h3>' +
            '<p style="font-size:.86rem;color:var(--muted)">' + esc([item.time, item.location, item.price].filter(Boolean).join(' · ')) + '</p>' +
            '<span class="card-link">Ver detalhes →</span></div></a>';
        }).join('') + '</div>';
      });
    });
  }

  function fieldHref(item) {
    var base = location.pathname.indexOf('/campos/') !== -1 ? '' : 'campos/';
    return base + 'atualizacao-detalhe.html?id=' + encodeURIComponent(item.id);
  }

  function renderFieldUpdates() {
    loadItems('fieldUpdates').then(function (all) {
      var items = all.filter(isPublished).sort(byPublished);
      document.querySelectorAll('[data-store-field-updates]').forEach(function (list) {
        var slug = list.getAttribute('data-store-field-updates');
        var own = items.filter(function (x) { return x.field === slug; });
        list.innerHTML = own.map(function (item) {
          return '<li><span class="ag-day">' + esc(item.fieldName || slug) + '</span>' +
            '<span class="ag-name"><a href="' + fieldHref(item) + '" style="color:inherit">' + esc(item.title || '') + '</a>' +
            '<small>' + esc(item.author || 'Publicação da IEBA') + '</small></span>' +
            '<span class="ag-time">→</span></li>';
        }).join('');
      });
      document.querySelectorAll('[data-store-field-updates-all]').forEach(function (grid) {
        grid.innerHTML = items.slice(0, 8).map(function (item) {
          return '<a class="card card-plain" href="' + fieldHref(item) + '" style="color:inherit;text-decoration:none">' +
            '<div class="card-body"><span class="badge badge-blue">' + esc(item.fieldName || item.field || '') + '</span>' +
            '<h3 class="card-title" style="margin-top:.75rem">' + esc(item.title || '') + '</h3>' +
            '<p style="font-size:.9rem;color:var(--muted)">' + esc(item.summary || '') + '</p>' +
            '<span class="card-link">Ver detalhes →</span></div></a>';
        }).join('');
      });
    });
  }

  function adminRow(item, key) {
    var editKey = key;
    var editFn = { eventos: 'editEvent', ministryEvents: 'editMinistryEvent', fieldUpdates: 'editFieldUpdate', atividades: 'editAtividade', comunicados: 'editComunicado', utilizadores: 'editUser', midia: 'editMidia' }[key];
    var collection = COLLECTIONS[key] || key;
    return '<div style="display:flex;align-items:center;gap:.8rem;padding:.85rem 1rem;border:1px solid var(--a-line);border-radius:9px;background:#FBFCFD;margin-top:.7rem">' +
      '<span class="a-avatar-sm">' + esc(titleOf(item, key).charAt(0).toUpperCase()) + '</span>' +
      '<div style="flex:1;min-width:0"><span class="strong">' + esc(titleOf(item, key)) + '</span>' +
      '<span class="sub">' + detailOf(item, key) + '</span></div>' +
      (key === 'eventos' || key === 'comunicados' ? '<button class="a-btn a-btn-ghost a-btn-sm" type="button" data-feature="' + esc(item.id) + '" data-collection="' + esc(collection) + '" data-featured="' + (item.featured ? '1' : '0') + '">' + (item.featured ? '★ Destaque' : '☆ Destacar') + '</button>' : '') +
      (key === 'midia' ? '<button class="a-btn a-btn-ghost a-btn-sm" type="button" data-visible="' + esc(item.id) + '" data-collection="' + esc(collection) + '" data-is-visible="' + (item.visible !== false ? '1' : '0') + '">' + (item.visible !== false ? '👁 Visível' : '🚫 Oculto') + '</button>' : '') +
      (editFn ? '<button class="a-btn a-btn-ghost a-btn-sm" type="button" data-edit-item="' + esc(item.id) + '" data-edit-key="' + esc(editKey) + '" title="Editar" aria-label="Editar">✏️</button>' : '') +
      '<button class="a-btn a-btn-danger a-btn-sm" type="button" data-remove-item="' + esc(item.id) + '" data-collection="' + esc(collection) + '">Remover</button>' +
      '</div>';
  }

  function openReader(key, collection, id) {
    loadItems(key).then(function (items) {
      var item = items.filter(function (x) { return x.id === id; })[0];
      if (!item) { return; }
      var isPrayer = key === 'pedidos';
      var body = isPrayer ? item.request : item.message;
      var contact = isPrayer ? (item.contact || item.email || '') : (item.email || '');
      var modal = document.getElementById('modal-read');
      if (!modal) {
        modal = document.createElement('div');
        modal.className = 'a-modal';
        modal.id = 'modal-read';
        modal.innerHTML = '<div class="a-modal-box"><div class="a-modal-head"><h3 id="modal-read-title">Mensagem</h3><button class="a-modal-close" type="button" aria-label="Fechar">×</button></div>' +
          '<div class="a-modal-body" id="modal-read-body"></div>' +
          '<div class="a-modal-foot"><button class="a-btn a-btn-ghost" type="button" id="modal-read-close">Fechar</button>' +
          '<a class="a-btn a-btn-primary" id="modal-read-reply" href="#">Responder por email</a></div></div>';
        document.body.appendChild(modal);
        modal.querySelector('.a-modal-close').addEventListener('click', function () { modal.classList.remove('open'); });
        document.getElementById('modal-read-close').addEventListener('click', function () { modal.classList.remove('open'); });
      }
      document.getElementById('modal-read-title').textContent = isPrayer ? 'Pedido de oração' : 'Mensagem recebida';
      document.getElementById('modal-read-body').innerHTML =
        '<p><strong>De:</strong> ' + esc(item.name || (isPrayer ? 'Pedido anónimo' : 'Visitante')) + '</p>' +
        (isPrayer ? '' : '<p><strong>Assunto:</strong> ' + esc(item.subject || '') + '</p>') +
        '<p><strong>Data:</strong> ' + esc(shortDate(item.createdAt)) + '</p>' +
        '<div class="note note-info">' + esc(body || 'Sem texto.') + '</div>' +
        '<p class="text-muted">A resposta é enviada por email; este painel não responde dentro da plataforma.</p>';
      var reply = document.getElementById('modal-read-reply');
      reply.href = contact ? 'mailto:' + encodeURIComponent(contact) + '?subject=' + encodeURIComponent(isPrayer ? 'Pedido de oração' : (item.subject || 'Mensagem')) : '#';
      reply.style.display = contact ? '' : 'none';
      modal.classList.add('open');
      if (isPrayer) {
        var actions = document.getElementById('modal-read-actions');
        if (!actions) {
          actions = document.createElement('div');
          actions.id = 'modal-read-actions';
          actions.className = 'a-actions';
          actions.style.marginTop = '1rem';
          document.getElementById('modal-read-body').appendChild(actions);
        }
        actions.innerHTML = ['Recebido', 'Em acompanhamento', 'Concluído'].map(function (s) {
          return '<button class="a-btn a-btn-sm ' + (item.status === s ? 'a-btn-gold' : 'a-btn-ghost') + '" type="button" data-prayer-status="' + a(s) + '" data-collection="' + a(collection) + '" data-prayer-id="' + a(id) + '">' + e(s) + '</button>';
        }).join('');
        actions.querySelectorAll('[data-prayer-status]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            if (window.IEBAAdmin && window.IEBAAdmin.setPrayerStatus) {
              window.IEBAAdmin.setPrayerStatus(btn.getAttribute('data-collection'), btn.getAttribute('data-prayer-id'), btn.getAttribute('data-prayer-status'));
              modal.classList.remove('open');
            }
          });
        });
      } else {
        var msgActions = document.getElementById('modal-read-actions');
        if (!msgActions) {
          msgActions = document.createElement('div');
          msgActions.id = 'modal-read-actions';
          msgActions.className = 'a-actions';
          msgActions.style.marginTop = '1rem';
          document.getElementById('modal-read-body').appendChild(msgActions);
        }
        msgActions.innerHTML = ['Pendente', 'Lido'].map(function (s) {
          return '<button class="a-btn a-btn-sm ' + (item.status === s ? 'a-btn-gold' : 'a-btn-ghost') + '" type="button" data-message-status="' + a(s) + '" data-collection="' + a(collection) + '" data-message-id="' + a(id) + '">' + e(s) + '</button>';
        }).join('');
        msgActions.querySelectorAll('[data-message-status]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            if (window.IEBAAdmin && window.IEBAAdmin.setPrayerStatus) {
              window.IEBAAdmin.setPrayerStatus(btn.getAttribute('data-collection'), btn.getAttribute('data-message-id'), btn.getAttribute('data-message-status'));
              modal.classList.remove('open');
            }
          });
        });
        if (window.IEBAAdmin && window.IEBAAdmin.markRead && item.status !== 'Lido') {
          window.IEBAAdmin.markRead(collection, id);
        }
      }
    });
  }

  function wireAdminButtons(host) {
    host.querySelectorAll('[data-read-item]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openReader(btn.getAttribute('data-read-key'), btn.getAttribute('data-collection'), btn.getAttribute('data-read-item'));
      });
    });
    host.querySelectorAll('[data-edit-item]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var fn = { eventos: 'editEvent', ministryEvents: 'editMinistryEvent', fieldUpdates: 'editFieldUpdate', atividades: 'editAtividade', comunicados: 'editComunicado', utilizadores: 'editUser', midia: 'editMidia', pedidos: 'openPrayer' }[btn.getAttribute('data-edit-key')];
        if (window.IEBAAdmin && fn && window.IEBAAdmin[fn]) { window.IEBAAdmin[fn](btn.getAttribute('data-edit-item')); }
      });
    });
    host.querySelectorAll('[data-feature]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (window.IEBAAdmin && window.IEBAAdmin.toggleFeatured) {
          window.IEBAAdmin.toggleFeatured(btn.getAttribute('data-collection'), btn.getAttribute('data-feature'), btn.getAttribute('data-featured') === '1');
        }
      });
    });
    host.querySelectorAll('[data-generalize]').forEach(function (btn) {
      if (window.IEBAAdmin && window.IEBAAdmin.isAdmin && !window.IEBAAdmin.isAdmin()) {
        btn.style.display = 'none';
        return;
      }
      btn.addEventListener('click', function () {
        if (window.IEBAAdmin && window.IEBAAdmin.addToGeneral) {
          window.IEBAAdmin.addToGeneral(btn.getAttribute('data-collection'), btn.getAttribute('data-generalize'));
        }
      });
    });
    host.querySelectorAll('[data-ministry-status]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (window.IEBAAdmin && window.IEBAAdmin.toggleMinistryStatus) {
          window.IEBAAdmin.toggleMinistryStatus(btn.getAttribute('data-collection'), btn.getAttribute('data-ministry-status'), btn.getAttribute('data-current'));
        }
      });
    });
    host.querySelectorAll('[data-progress-input]').forEach(function (input) {
      input.addEventListener('change', function () {
        var value = Math.max(0, Math.min(100, Number(input.value) || 0));
        input.value = String(value);
        if (window.IEBAAdmin && window.IEBAAdmin.setProgress) {
          window.IEBAAdmin.setProgress(input.getAttribute('data-collection'), input.getAttribute('data-progress-id'), value);
        }
      });
    });
    host.querySelectorAll('[data-visible]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (window.IEBAAdmin && window.IEBAAdmin.toggleVisible) {
          window.IEBAAdmin.toggleVisible(btn.getAttribute('data-collection'), btn.getAttribute('data-visible'), btn.getAttribute('data-is-visible') === '1');
        }
      });
    });
    host.querySelectorAll('[data-publish]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (window.IEBAAdmin && window.IEBAAdmin.publishItem) {
          window.IEBAAdmin.publishItem(btn.getAttribute('data-collection'), btn.getAttribute('data-publish'));
        }
      });
    });
    host.querySelectorAll('[data-remove-item]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (window.confirm('Remover este registo? Esta ação apaga-o permanentemente do painel e do site.') && window.IEBAAdmin && window.IEBAAdmin.removeItem) {
          window.IEBAAdmin.removeItem(btn.getAttribute('data-collection'), btn.getAttribute('data-remove-item'));
        }
      });
    });
  }

  function shortDate(value) {
    if (!value) { return '—'; }
    var m = String(value).match(/(\d{2})\/(\d{2})\/(\d{4})/);
    return m ? m[1] + '/' + m[2] + '/' + m[3] : String(value).slice(0, 10);
  }
  function rowActions(item, key, collection, noPublish) {
    var editKey = (key === 'eventos' && item.general !== true) ? 'ministryEvents' : key;
    var editFn = { eventos: 'editEvent', ministryEvents: 'editMinistryEvent', fieldUpdates: 'editFieldUpdate', atividades: 'editAtividade', comunicados: 'editComunicado', utilizadores: 'editUser', midia: 'editMidia', contactos: 'editMessage' }[editKey];
    var html = '<div class="a-actions">';
    if (key === 'ministerios') {
      var active = !/desativado|inativo/i.test(String(item.status || 'Ativo'));
      html += '<button class="a-btn a-btn-sm ' + (active ? 'a-btn-ghost' : 'a-btn-primary') + '" type="button" data-ministry-status="' + esc(item.id) + '" data-collection="' + esc(collection) + '" data-current="' + (active ? 'Ativo' : 'Desativado') + '" title="Ativar ou desativar ministério">' + (active ? 'Desativar' : 'Ativar') + '</button>';
    }
    if (key === 'contactos' || key === 'pedidos') {
      html += '<button class="a-btn a-btn-ghost a-btn-sm" type="button" data-read-item="' + esc(item.id) + '" data-read-key="' + esc(key) + '" data-collection="' + esc(collection) + '" title="Ler mensagem">Ler</button>';
    }
    if ((key === 'eventos' || key === 'ministryEvents') && item.general !== true) {
      html += '<button class="a-btn a-btn-primary a-btn-sm" type="button" data-generalize="' + esc(item.id) + '" data-collection="' + esc(collection) + '" title="Adicionar aos eventos gerais">Adicionar aos gerais</button>';
    }
    if ((key === 'comunicados') || (key === 'eventos' && item.general === true)) {
      html += '<button class="a-feature-btn" type="button" data-feature="' + esc(item.id) + '" data-collection="' + esc(collection) + '" data-featured="' + (item.featured ? '1' : '0') + '" title="Destacar na página principal">' + (item.featured ? '★' : '☆') + '</button>';
    }
    if (editFn) {
      html += '<button class="a-btn a-btn-ghost a-btn-sm" type="button" data-edit-item="' + esc(item.id) + '" data-edit-key="' + esc(editKey) + '" title="Editar">✏️</button>';
    }
    if (!noPublish && !/published|publicado|aprovado/i.test(String(item.status || ''))) {
      html += '<button class="a-btn a-btn-primary a-btn-sm" type="button" data-publish="' + esc(item.id) + '" data-collection="' + esc(collection) + '" title="Aprovar e publicar">Publicar</button>';
    }
    html += '<button class="a-btn a-btn-danger a-btn-sm" type="button" data-remove-item="' + esc(item.id) + '" data-collection="' + esc(collection) + '" title="Remover">🗑</button></div>';
    return html;
  }
  function badge(text) {
    var cls = /A realizar|Pendente|Recebido/.test(text) ? 'blue' : /Realizado|Concluído|Publicado|Ativo|Confirmado|Lido/.test(text) ? 'green' : /Cancelado|Rejeitado/.test(text) ? 'red' : 'gray';
    return '<span class="a-badge ' + cls + '">' + esc(text || '—') + '</span>';
  }
  var TABLE_BUILDERS = {
    eventos: function (it) { return ['<span class="strong">' + esc(it.title || '') + '</span>', esc(it.date || ''), shortDate(it.publishedAt || it.createdAt), it.general === false ? '<span class="a-badge blue">Ministério · ' + esc(it.ministryId || it.ministry || '') + '</span>' : '<span class="a-badge green">Geral</span>', badge(phaseOf(it)), rowActions(it, 'eventos', 'events')]; },
    'eventos-proximos': function (it) { return ['<span class="strong">' + esc(it.title || '') + '</span>', esc(it.date || ''), esc(it.ministry || ''), badge(phaseOf(it)), rowActions(it, 'eventos', 'events', true)]; },
    ministryEvents: function (it) { return ['<span class="strong">' + esc(it.title || '') + '</span>', esc(it.ministryId || it.ministry || ''), esc(it.date || ''), esc(it.price || '—'), badge(phaseOf(it)), rowActions(it, 'ministryEvents', 'events')]; },
    atividades: function (it) { return [esc(it.day || ''), '<span class="strong">' + esc(it.name || '') + '</span>', esc(it.time || ''), esc(it.ministry || ''), badge('Ativo'), rowActions(it, 'atividades', 'activities')]; },
    comunicados: function (it) { return ['<span class="strong">' + esc(it.title || '') + '</span>', esc(it.source || 'IEBA'), esc(it.date || ''), it.featured ? '<span class="a-badge gold">Sim</span>' : '<span class="a-badge gray">Não</span>', badge(it.status || 'Publicado'), rowActions(it, 'comunicados', 'announcements')]; },
    projetos: function (it) {
      var pct = Math.max(0, Math.min(100, Number(it.progress) || 0));
      return ['<span class="strong">' + esc(it.name || '') + '</span>', esc(it.beneficiaries || ''), badge(it.status || 'Em curso'),
        '<div class="a-progress" style="max-width:110px"><span style="width:' + pct + '%"></span></div>' +
        '<div class="a-progress-edit"><input type="number" min="0" max="100" value="' + pct + '" data-progress-input data-progress-id="' + esc(it.id) + '" data-collection="projects" aria-label="Progresso %"> <span>%</span></div>',
        rowActions(it, 'projetos', 'projects')];
    },
    pedidos: function (it) { return [esc(it.id ? it.id.slice(0, 8) : '—'), esc(it.name || 'Pedido anónimo'), '<span class="text-muted">Clique em Ler para ver o pedido</span>', badge(it.status || 'Recebido'), it.confidential ? '<span class="a-badge gold">Confidencial</span>' : '<span class="a-badge gray">Identificado</span>', rowActions(it, 'pedidos', 'prayerRequests', true)]; },
    contactos: function (it) { return ['<span class="strong">' + esc(it.name || 'Visitante') + '</span>', esc(it.subject || ''), '<span class="text-muted">Clique em Ler para ver a mensagem</span>', shortDate(it.createdAt), badge(it.status || 'Pendente'), rowActions(it, 'contactos', 'contactMessages', true)]; },
    doacoes: function (it) { return [esc(it.id ? it.id.slice(0, 8) : '—'), esc(it.name || 'Anónimo'), esc(it.channel || 'Online'), esc(it.purpose || ''), esc(it.value || ''), badge(it.status || 'Confirmado'), rowActions(it, 'doacoes', 'donations', true)]; },
    utilizadores: function (it) { return ['<span class="strong">' + esc(it.name || '') + '</span>', esc(it.email || ''), esc(it.role === 'admin' ? 'Administrador geral' : 'Responsável'), (it.pages || []).length + ' página(s)', badge('Ativo'), rowActions(it, 'utilizadores', 'users', true)]; },
    cultos: function (it) { return [esc(it.day || ''), '<span class="strong">' + esc(it.name || it.Atividade || '') + '</span>', esc(it.time || it['Horário'] || ''), esc(it.ministry || ''), badge(it.status || 'Ativo'), rowActions(it, 'cultos', 'services')]; },
    ministerios: function (it) { return ['<span class="strong">' + esc(it.name || it.Nome || '') + '</span>', esc(it.tagline || it.Identidade || ''), esc((it.activities || []).length), esc(it.responsavel || 'A definir'), badge(it.status || 'Ativo'), rowActions(it, 'ministerios', 'ministries')]; },
    notificacoes: function (it) { return ['<span class="strong">' + esc(it.title || '') + '</span>', esc(it.topic || ''), esc(String(it.message || '').slice(0, 70)), shortDate(it.createdAt), badge(it.status || 'Registada'), rowActions(it, 'notificacoes', 'notifications', true)]; },
    auditoria: function (it) { return [shortDate(it.createdAt), esc(it.createdBy || it.utilizador || '—'), esc(it.action || it.acao || ''), esc(it.resource || it.recurso || ''), badge(it.result || it.resultado || 'Sucesso')]; },
    fieldUpdates: function (it) { return ['<span class="strong">' + esc(it.title || '') + '</span>', esc(it.fieldName || it.field || ''), esc(it.date || ''), esc(String(it.summary || '').slice(0, 60)), badge(it.status || 'published'), rowActions(it, 'fieldUpdates', 'fieldUpdates', true)]; }
  };

  function renderAdminTable() {
    document.querySelectorAll('[data-store-render-admin]').forEach(function (host) {
      var key = host.getAttribute('data-store-render-admin');
      var builder = TABLE_BUILDERS[key];
      var card = host.closest('.a-card');
      var table = card ? card.querySelector('table.a-table') : null;
      if (!builder || !table) { return; }
      var tbody = table.querySelector('tbody');
      if (!tbody) { return; }
      loadItems(key).then(function (items) {
        if (key === 'ministryEvents') {
          items = items.filter(function (x) { return x.general === false && (x.ministryId || x.ministry); }).sort(byPublished);
        } else if (key === 'eventos' || key === 'eventos-proximos') {
          if (key === 'eventos-proximos') {
            items = items.filter(function (x) { return x.general !== false && phaseOf(x) === 'A realizar'; });
          }
          items = items.sort(byPublished);
        }
        items = items.sort(byPublished);
        tbody.querySelectorAll('[data-firebase-row]').forEach(function (n) { n.remove(); });
        items.forEach(function (item) {
          var tr = document.createElement('tr');
          tr.setAttribute('data-firebase-row', '');
          tr.setAttribute('data-search-row', '');
          tr.setAttribute('data-status', item.status || '');
          tr.innerHTML = builder(item).map(function (cell) { return '<td>' + cell + '</td>'; }).join('');
          tbody.appendChild(tr);
        });
        wireAdminButtons(tbody);
      });
    });
  }

  function renderAdmin() {
    var hosts = [];
    document.querySelectorAll('[data-store-render-admin]').forEach(function (h) { hosts.push([h, h.getAttribute('data-store-render-admin')]); });
    hosts.forEach(function (pair) {
      var host = pair[0], key = pair[1];
      if (TABLE_BUILDERS[key]) { return; }
      loadItems(key).then(function (items) {
        items = items.sort(byPublished);
        if (!items.length) { return; }
        host.innerHTML = items.map(function (item) { return adminRow(item, key); }).join('');
        wireAdminButtons(host);
      });
    });
  }

  function renderActivities() {
    document.querySelectorAll('[data-store-activities-grid]').forEach(function (grid) {
      loadItems('atividades').then(function (items) {
        grid.querySelectorAll('[data-firebase-activity-card]').forEach(function (n) { n.remove(); });
        items.filter(isPublished).sort(byPublished).slice(0, 6).forEach(function (item) {
          var card = document.createElement('article');
          card.className = 'card';
          card.setAttribute('data-firebase-activity-card', '');
          card.innerHTML = '<div class="card-body"><span class="badge badge-blue">' + esc(item.day || '') + ' · ' + esc(item.time || '') + '</span>' +
            '<h3 class="card-title" style="margin-top:.75rem">' + esc(item.name || '') + '</h3>' +
            '<p style="font-size:.88rem;color:var(--muted);margin:0">' + esc(item.description || item.details || '') + '</p></div>';
          grid.appendChild(card);
        });
      });
    });
    document.querySelectorAll('[data-store-activities]').forEach(function (tbody) {
      loadItems('atividades').then(function (items) {
        tbody.querySelectorAll('[data-firebase-activity]').forEach(function (n) { n.remove(); });
        items.filter(isPublished).sort(byPublished).forEach(function (item) {
          var tr = document.createElement('tr');
          tr.setAttribute('data-firebase-activity', '');
          tr.innerHTML = '<td class="day">' + esc(item.day || '') + '</td>' +
            '<td class="time">' + esc(item.time || '') + '</td>' +
            '<td>' + esc(item.name || '') + '</td>' +
            '<td>' + esc(item.ministry || '') + '</td>' +
            '<td>' + esc(item.description || item.details || '') + '</td>';
          tbody.appendChild(tr);
        });
      });
    });
  }

  function renderStatCounts() {
    document.querySelectorAll('[data-stat-count]').forEach(function (el) {
      var source = el.getAttribute('data-stat-count');
      var filter = el.getAttribute('data-stat-filter') || '';
      loadItems(source).then(function (items) {
        var rules = filter.split(';').filter(Boolean).map(function (rule) {
          var i = rule.indexOf(':');
          return [rule.slice(0, i), rule.slice(i + 1)];
        });
        var count = items.filter(function (item) {
          return rules.every(function (rule) {
            var value = item[rule[0]];
            if (rule[1] === 'true') { return value === true; }
            if (rule[1] === 'false') { return value === false; }
            if (rule[1] === 'now') {
              var year = String(new Date().getFullYear());
              return String(value == null ? '' : value).indexOf(year) === 0;
            }
            return String(value == null ? '' : value) === rule[1];
          });
        }).length;
        el.textContent = String(count).padStart(2, '0');
      });
    });
  }

  function prayerYear(item) {
    var value = String(item.createdAt || item.publishedAt || item.date || item.updatedAt || '');
    var match = value.match(/(?:19|20)\d{2}/);
    return match ? match[0] : String(new Date().getFullYear());
  }

  function renderPrayerReport() {
    var select = document.querySelector('[data-prayer-year]');
    var host = document.querySelector('[data-prayer-report]');
    if (!select || !host) { return; }
    loadItems('pedidos').then(function (items) {
      items = items.sort(byPublished);
      var years = {};
      items.forEach(function (item) { years[prayerYear(item)] = true; });
      var list = Object.keys(years).sort().reverse();
      if (!list.length) { list = [String(new Date().getFullYear())]; }
      var previous = select.value;
      select.innerHTML = list.map(function (y) { return '<option value="' + esc(y) + '">' + esc(y) + '</option>'; }).join('');
      if (list.indexOf(previous) !== -1) { select.value = previous; }
      if (!select.dataset.bound) {
        select.dataset.bound = '1';
        select.addEventListener('change', function () { renderPrayerReport(); });
      }
      var year = select.value;
      var own = items.filter(function (item) { return prayerYear(item) === year; });
      var statuses = ['Recebido', 'Em acompanhamento', 'Concluído'];
      var rows = own.map(function (item) {
        return '<tr><td>' + esc(item.id || '') + '</td><td>' + esc(item.name || 'Pedido anónimo') + '</td>' +
          '<td>' + badge(item.status || 'Recebido') + '</td>' +
          '<td>' + (item.confidential ? 'Sim' : 'Não') + '</td>' +
          '<td>' + esc(shortDate(item.createdAt || item.date || '')) + '</td></tr>';
      }).join('');
      host.innerHTML = '<div class="a-stats">' + statuses.map(function (s) {
        return '<div class="a-stat"><div class="stat-top"><span class="label">' + esc(s) + '</span><span class="stat-ico">🙏</span></div><div class="value">' +
          String(own.filter(function (x) { return x.status === s; }).length).padStart(2, '0') + '</div><div class="trend">' + esc(year) + '</div></div>';
      }).join('') + '</div>' +
        '<div class="note note-info" style="margin-top:1rem"><strong>Total no ano:</strong> ' + own.length +
        ' · <strong>Confidenciais:</strong> ' + own.filter(function (x) { return x.confidential; }).length + '</div>' +
        '<div class="table-wrap" style="margin-top:1.25rem"><table class="a-table"><thead><tr><th>Ref.</th><th>Nome</th><th>Estado</th><th>Confidencial</th><th>Data</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="5">Nenhum pedido registado neste ano.</td></tr>') + '</tbody></table></div>' +
        '<p class="text-muted">O corpo dos pedidos não é mostrado neste relatório, para preservar a confidencialidade.</p>';
    });
  }

  function renderCounts() {
    document.querySelectorAll('[data-subscriber-count]').forEach(function (el) {
      loadItems('subscritores').then(function (items) {
        el.textContent = String(items.filter(function (x) { return x.status !== 'Inativo'; }).length);
      });
    });
    document.querySelectorAll('[data-notification-count]').forEach(function (el) {
      loadItems('notificacoes').then(function (items) { el.textContent = String(items.length); });
    });
  }

  function renderEventStats() {
    var host = document.querySelector('[data-event-stats]');
    if (!host) { return; }
    loadItems('eventos').then(function (items) {
      var gerais = items.filter(function (x) { return x.general !== false; });
      var phases = ['A realizar', 'Realizado', 'Cancelado', 'Arquivado'];
      host.innerHTML = '<div class="note note-info"><strong>Eventos gerais:</strong> ' + gerais.length +
        ' · ' + phases.map(function (p) {
          return p + ': ' + gerais.filter(function (x) { return phaseOf(x) === p; }).length;
        }).join(' · ') + '</div>';
    });
  }

  function renderAll() {
    renderPublic();
    renderActivities();
    renderMinistryEvents();
    renderFieldUpdates();
    renderCounts();
    renderStatCounts();
    renderPrayerReport();
    renderEventStats();
    renderAgenda();
    renderCarousel();
    renderAdmin();
    renderAdminTable();
  }
  renderAll();
  function attachAuth() {
    var fb = window.IEBAFirebase;
    if (fb && fb.enabled && fb.auth && fb.auth.onAuthStateChanged && !fb._renderAttached) {
      fb._renderAttached = true;
      fb.auth.onAuthStateChanged(function () { window.setTimeout(renderAll, 250); });
    }
  }
  attachAuth();
  window.addEventListener('ieba:firebase-ready', function () { renderAll(); attachAuth(); });
  window.addEventListener('ieba:data-changed', function () { window.setTimeout(renderAll, 50); });
})();
