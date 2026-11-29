(function () {
  'use strict';

  var SESSION_KEY = 'ieba_session';
  var COLLECTIONS = {
    eventos: 'events', atividades: 'activities', comunicados: 'announcements',
    utilizadores: 'users', midia: 'media',
    notificacoes: 'notifications', subscritores: 'subscribers',
    pedidos: 'prayerRequests', ministryEvents: 'events', fieldUpdates: 'fieldUpdates'
  };
  var LOCAL_KEYS = {};
  Object.keys(COLLECTIONS).forEach(function (k) { LOCAL_KEYS[COLLECTIONS[k]] = k; });

  var LEADER_PAGES = ['dashboard', 'eventos', 'cultos', 'ministerios', 'atividades', 'midia',
    'projetos', 'comunicados', 'notificacoes', 'pedidos', 'contactos'];

  function allowedPages(session) {
    if (!session) { return []; }
    if (session.role === 'admin') {
      return ['dashboard', 'eventos', 'cultos', 'ministerios', 'atividades', 'midia', 'projetos',
        'comunicados', 'notificacoes', 'pedidos', 'contactos', 'doacoes', 'utilizadores', 'auditoria', 'configuracoes'];
    }
    return (session.pages || []).filter(function (p) { return LEADER_PAGES.indexOf(p) !== -1; });
  }

  function logAudit(action, resource, result) {
    var entry = { action: action, resource: resource, result: result || 'Sucesso', createdAt: new Date().toISOString() };
    if (fbReady()) {
      IEBAFirebase.data.add('auditLogs', Object.assign({ createdBy: IEBAFirebase.auth.currentUser.uid }, entry)).catch(function () {});
    } else if (window.IEBAStore) {
      IEBAStore.add('auditoria', entry);
    }
  }

  function getSession() {
    try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); }
    catch (err) { return null; }
  }
  function initials(name) {
    return String(name || 'IEBA').trim().split(/\s+/).slice(0, 2).map(function (p) { return p.charAt(0).toUpperCase(); }).join('');
  }
  function fbReady() {
    var fb = window.IEBAFirebase;
    return !!(fb && fb.enabled && fb.data && fb.auth && fb.auth.currentUser);
  }
  function reloadLater(message) {
    window.dispatchEvent(new CustomEvent('ieba:data-changed'));
  }

  function showToast(message) {
    if (!message || !/erro|inválid|indisponível|sem permiss|não foi possível|falhou|selecione/i.test(String(message))) { return; }
    var anchor = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    var container = (anchor && anchor.closest('.a-field, .a-modal-body, .a-card-body, form, .admin-top-actions')) ||
      document.querySelector('main.admin-content') || document.body;
    var existing = container.querySelector(':scope > .a-inline-error');
    if (existing) { existing.remove(); }
    var box = document.createElement('div');
    box.className = 'a-inline-error';
    box.textContent = String(message);
    container.appendChild(box);
    window.setTimeout(function () { box.remove(); }, 5000);
  }

  var isLogin = document.body.classList.contains('login-body');

  function syncSeed() {
    var seed = window.IEBA_SEED;
    if (!seed || !fbReady() || localStorage.getItem('ieba_seed_synced') === '1') { return; }
    var map = {
      events: (seed.events || []).concat(seed.ministryEvents || []),
      announcements: seed.announcements || [],
      projects: seed.projects || [],
      activities: seed.activities || [],
      services: seed.services || [],
      media: seed.media || [],
      ministries: seed.ministries || [],
      prayerRequests: seed.prayerRequests || [],
      contactMessages: seed.contactMessages || [],
      donations: seed.donations || [],
      notifications: seed.notifications || [],
      subscribers: seed.subscribers || [],
      users: seed.users || [],
      auditLogs: seed.auditLogs || [],
      fieldUpdates: seed.fieldUpdates || []
    };
    var jobs = Object.keys(map).map(function (collection) {
      if (!map[collection].length) { return Promise.resolve(); }
      return IEBAFirebase.data.list(collection).then(function (existing) {
        var names = existing.map(function (x) { return x.title || x.name || ''; });
        return Promise.all(map[collection].filter(function (x) {
          return names.indexOf(x.title || x.name || '') === -1;
        }).map(function (x) { return IEBAFirebase.data.add(collection, x).catch(function () {}); }));
      }).catch(function () { return null; });
    });
    Promise.all(jobs).then(function () {
      localStorage.setItem('ieba_seed_synced', '1');
      reloadLater('Publicações oficiais sincronizadas no Firestore.');
    });
  }

  function applySession(session) {
    document.body.style.visibility = '';
    if (session.role === 'admin') { syncSeed(); }
    var pages = allowedPages(session);
    var current = document.body.getAttribute('data-admin-page');
    if (session.role !== 'admin' && current && pages.indexOf(current) === -1) {
      window.location.href = 'dashboard.html'; return;
    }
    if (session.role !== 'admin') {
      document.querySelectorAll('.admin-nav a[data-page]').forEach(function (a) {
        if (pages.indexOf(a.getAttribute('data-page')) === -1) { a.style.display = 'none'; }
      });
    }
    var avatar = document.getElementById('admin-user-initials');
    if (avatar) {
      avatar.textContent = initials(session.name || (session.role === 'admin' ? 'Administrador Geral' : 'Responsável'));
      avatar.title = (session.name || 'Utilizador') + (session.role === 'admin' ? ' — Administrador geral' : ' — Responsável');
    }
  }

  function findUserDoc(email) {
    var fb = window.IEBAFirebase;
    if (!fb || !fb.data) { return Promise.resolve(null); }
    var uid = fb.auth.currentUser.uid;
    return fb.data.get('users', uid).then(function (doc) {
      if (doc) { return doc; }
      return fb.data.list('users').then(function (users) {
        return users.filter(function (x) {
          return x.id === uid || x.uid === uid || (email && String(x.email || '').toLowerCase() === email);
        })[0] || null;
      }).catch(function () { return null; });
    }).catch(function () { return null; });
  }

  var guardTries = 0;
  var guardDone = false;
  function guard() {
    if (isLogin || guardDone) { return; }
    var fb = window.IEBAFirebase;
    if (!fb || !fb.enabled || !fb.auth || !fb.auth.currentUser) {
      guardTries += 1;
      if (guardTries > 120) {
        guardDone = true;
        document.body.style.visibility = '';
        showToast('Não foi possível ligar ao Firebase. Verifique a ligação e tente novamente.');
        window.location.href = 'login.html';
        return;
      }
      window.setTimeout(guard, 250);
      return;
    }
    var session = getSession();
    if (session && session.uid === fb.auth.currentUser.uid) { guardDone = true; applySession(session); return; }
    guardDone = true;
    findUserDoc(session && session.email).then(function (doc) {
      if (!doc || (doc.role !== 'admin' && doc.role !== 'leader')) {
        return fb.sdk.auth.signOut().then(function () { window.location.href = 'login.html'; });
      }
      localStorage.setItem(SESSION_KEY, JSON.stringify({
        role: doc.role, name: doc.name || doc.email || session.email || 'Utilizador',
        email: doc.email || (session && session.email) || '', pages: doc.pages || [], uid: fb.auth.currentUser.uid
      }));
      window.location.reload();
    }).catch(function () { window.location.href = 'login.html'; });
  }

  if (!isLogin) {
    document.body.style.visibility = 'hidden';
    window.addEventListener('ieba:firebase-ready', function () { guard(); }, { once: true });
    guard();
  }

  var sidebar = document.getElementById('sidebar');
  var menuBtn = document.querySelector('[data-admin-menu]');
  if (sidebar && menuBtn) {
    menuBtn.addEventListener('click', function () { sidebar.classList.toggle('open'); });
    document.addEventListener('click', function (e) {
      if (window.innerWidth <= 900 && sidebar.classList.contains('open') &&
          !sidebar.contains(e.target) && !menuBtn.contains(e.target)) { sidebar.classList.remove('open'); }
    });
  }

  var PAGE_COLLECTION = {
    dashboard: 'events', eventos: 'events', cultos: 'services', ministerios: 'ministries',
    atividades: 'activities', midia: 'media', projetos: 'projects', pedidos: 'prayerRequests',
    contactos: 'contactMessages', doacoes: 'donations', utilizadores: 'users',
    auditoria: 'auditLogs', configuracoes: 'siteSettings', comunicados: 'announcements',
    notificacoes: 'notifications'
  };

  document.querySelectorAll('[data-generic-edit]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      showToast('Registo de exemplo — a edição está disponível nos registos reais criados no painel.');
    });
  });

  document.querySelectorAll('[data-generic-remove]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var row = btn.closest('tr');
      var cells = row ? row.querySelectorAll('td') : [];
      var strong = cells.length ? cells[0].querySelector('.strong') : null;
      var title = strong ? strong.textContent.trim() : '';
      if (!window.confirm('Remover "' + title + '"?')) { return; }
      var page = document.body.getAttribute('data-admin-page');
      var collection = PAGE_COLLECTION[page] || 'misc';
      if (fbReady() && IEBAFirebase.data) {
        IEBAFirebase.data.list(collection).then(function (items) {
          var found = items.filter(function (x) { return (x.title || x.name) === title; })[0];
          if (found) { return IEBAFirebase.data.remove(collection, found.id).then(function () { reloadLater('Registo removido.'); }); }
          showToast('Registo de exemplo — não existe na base de dados.');
        }).catch(function () { showToast('Erro ao remover.'); });
      } else { showToast('Registo de exemplo.'); }
    });
  });

  var search = document.querySelector('[data-admin-search]');
  if (search) {
    search.addEventListener('input', function () {
      var term = search.value.toLowerCase().trim();
      document.querySelectorAll('[data-search-row]').forEach(function (row) {
        row.classList.toggle('hide-row', term !== '' && row.textContent.toLowerCase().indexOf(term) === -1);
      });
    });
  }

  document.querySelectorAll('.a-filterbar button').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var group = btn.closest('.a-card');
      group.querySelectorAll('.a-filterbar button').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      var value = btn.getAttribute('data-admin-filter');
      group.querySelectorAll('[data-status]').forEach(function (row) {
        row.classList.toggle('hide-row', value !== 'all' && row.getAttribute('data-status') !== value);
      });
    });
  });

  document.querySelectorAll('[data-modal-open]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var modal = document.getElementById(btn.getAttribute('data-modal-open'));
      if (modal) { modal.classList.add('open'); }
    });
  });
  document.querySelectorAll('.a-modal').forEach(function (modal) {
    var close = function () { modal.classList.remove('open'); };
    var x = modal.querySelector('.a-modal-close');
    if (x) { x.addEventListener('click', close); }
    modal.addEventListener('click', function (e) { if (e.target === modal) { close(); } });
    modal.querySelectorAll('[data-modal-cancel]').forEach(function (b) { b.addEventListener('click', close); });
  });

  function collectForm(form) {
    var data = {};
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name) { return; }
      var count = 0;
      Array.prototype.forEach.call(form.elements, function (x) { if (x.name === el.name) { count++; } });
      if (count > 1) {
        if (el.checked) { (data[el.name] = data[el.name] || []).push(el.value); }
        else if (!data[el.name]) { data[el.name] = []; }
      } else if (el.type === 'checkbox') { data[el.name] = el.checked; }
      else { data[el.name] = el.value; }
    });
    return data;
  }

  function fillModal(modal, item) {
    Object.keys(item).forEach(function (key) {
      var el = modal.querySelector('[name="' + key + '"]');
      if (!el) { return; }
      if (el.type === 'checkbox') { el.checked = !!item[key]; }
      else { el.value = item[key] == null ? '' : item[key]; }
    });
    if (item.pages) {
      modal.querySelectorAll('[name="pages"]').forEach(function (cb) {
        cb.checked = item.pages.indexOf(cb.value) !== -1;
      });
    }
  }

  function processForm(form) {
      if (form.classList.contains('login-form')) { return loginSubmit(form); }
      var imageInput = form.querySelector('[data-image-input]');
      var file = imageInput && imageInput.files && imageInput.files[0];
      if (!file) { continueProcess(form); return; }
      if (file.size > 900 * 1024) {
        showToast('Erro: a imagem deve ter menos de 900 KB.');
        return;
      }
      var reader = new FileReader();
      reader.onload = function () {
        var hidden = form.querySelector('[name="image"]');
        if (hidden) { hidden.value = String(reader.result); }
        continueProcess(form);
      };
      reader.onerror = function () { showToast('Erro ao ler a imagem.'); };
      reader.readAsDataURL(file);
  }

  function loginSubmit(form) {
      if (form.classList.contains('login-form')) {
        var email = form.querySelector('#login-email').value.trim().toLowerCase();
        var pass = form.querySelector('#login-pass').value;
        function finish(next) {
          if (!next) { showToast('Credenciais inválidas.'); return; }
          localStorage.setItem(SESSION_KEY, JSON.stringify(next));
          window.location.href = 'dashboard.html';
        }
        // SEGURANÇA: autenticação exclusivamente via Firebase Auth.
        // Removido fallback localStorage que comparava palavras-passe em texto claro.
        if (!window.IEBAFirebase || !IEBAFirebase.enabled || !IEBAFirebase.sdk || !IEBAFirebase.auth) {
          showToast('Autenticação indisponível. Configure o Firebase antes de aceder ao painel.');
          return;
        }
        IEBAFirebase.sdk.auth.signInWithEmailAndPassword(IEBAFirebase.auth, email, pass)
          .then(function (cred) {
            var uid = cred.user.uid;
            return findUserDoc(email).then(function (doc) {
              if (!doc || (doc.role !== 'admin' && doc.role !== 'leader')) {
                return IEBAFirebase.sdk.auth.signOut().then(function () { throw new Error('sem permissao'); });
              }
              finish({ role: doc.role, name: doc.name || email, email: doc.email || email, pages: doc.pages || [], uid: uid });
            });
          })
          .catch(function (err) {
            showToast('Credenciais inválidas ou sem permissão.');
          });
        return;
      }
  }

  function continueProcess(form) {
      var modal = form.closest('.a-modal');
      var storeKey = form.getAttribute('data-store-key');
      if (!storeKey) {
        if (modal) { modal.classList.remove('open'); }
        showToast('Alterações guardadas com sucesso.');
        form.reset();
        return;
      }

      var mode = form.getAttribute('data-store-mode');
      var editId = modal ? modal.getAttribute('data-edit-id') : null;
      var payload = collectForm(form);
      var collection = COLLECTIONS[storeKey] || storeKey;

      delete payload.password;
      if (storeKey === 'ministryEvents') {
        payload.general = false;
        payload.ministryId = payload.ministry || '';
      } else if (storeKey === 'eventos') {
        payload.general = true;
      }
      if ((storeKey === 'eventos' || storeKey === 'ministryEvents') && !payload.fase) {
        payload.fase = 'A realizar';
      }
      if (storeKey === 'ministerios' && !payload.status) { payload.status = 'Ativo'; }
      if (storeKey === 'projetos') {
        if (!payload.status) { payload.status = 'Em curso'; }
        payload.progress = Math.max(0, Math.min(100, Number(payload.progress) || 0));
      }
      if (storeKey === 'fieldUpdates' && payload.field) {
        var seedUpdates = (window.IEBA_SEED && window.IEBA_SEED.fieldUpdates) || [];
        var fieldMatch = seedUpdates.filter(function (x) { return x.field === payload.field; })[0];
        payload.fieldName = fieldMatch ? fieldMatch.fieldName : payload.field;
      }
      if (storeKey === 'utilizadores') {
        payload.role = 'leader';
        payload.pages = allowedPages({ role: 'leader', pages: payload.pages });
      }
      if (storeKey === 'configuracoes') {
        if (fbReady() && IEBAFirebase.data.set) {
          IEBAFirebase.data.set('siteSettings', 'geral', Object.assign(payload, { updatedAt: new Date().toISOString() }))
            .then(function () { logAudit('Atualizou configurações', 'siteSettings/geral', 'Sucesso'); reloadLater('Configurações guardadas no Firestore.'); })
            .catch(function () { showToast('Erro ao guardar configurações.'); });
        } else if (window.IEBAStore) {
          IEBAStore.add('configuracoes', payload);
          reloadLater('Configurações guardadas localmente.');
        }
        return;
      }

      if (fbReady()) {
        if (mode !== 'edit' || !editId) {
          payload.status = 'draft';
          payload.createdBy = IEBAFirebase.auth.currentUser.uid;
          payload.createdAt = new Date().toISOString();
        }
        var operation = (mode === 'edit' && editId)
          ? IEBAFirebase.data.update(collection, editId, payload)
          : IEBAFirebase.data.add(collection, payload);
        operation.then(function () {
          if (modal) { modal.classList.remove('open'); modal.removeAttribute('data-edit-id'); }
          logAudit('Guardou ' + collection, editId || collection, 'Rascunho');
          reloadLater('Guardado com sucesso. Publique quando estiver aprovado.');
        }).catch(function (err) {
          showToast('Erro ao guardar: ' + (err && err.message ? err.message.slice(0, 60) : 'desconhecido'));
        });
        return;
      }

      if (mode === 'edit' && editId && IEBAStore) {
        IEBAStore.update(storeKey, editId, payload);
      } else if (IEBAStore) {
        payload.status = 'draft';
        payload.createdAt = new Date().toISOString();
        IEBAStore.add(storeKey, payload);
      }
      logAudit('Guardou ' + collection, editId || collection, 'Rascunho');
      if (modal) { modal.classList.remove('open'); modal.removeAttribute('data-edit-id'); }
      reloadLater();
  }

  document.querySelectorAll('[data-admin-form]').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (window.IEBA_FIREBASE_CONFIG && !(window.IEBAFirebase && IEBAFirebase.enabled)) {
        var handled = false;
        var timer = null;
        function go() {
          if (handled) { return; }
          handled = true;
          if (timer) { window.clearTimeout(timer); }
          var modal = form.closest('.a-modal');
          if (!document.contains(form) || (modal && !modal.classList.contains('open'))) { return; }
          processForm(form);
        }
        window.addEventListener('ieba:firebase-ready', go, { once: true });
        timer = window.setTimeout(go, 5000);
        showToast('A ligar ao serviço de dados...');
        return;
      }
      processForm(form);
    });
  });

  document.querySelectorAll('[data-toast]').forEach(function (btn) {
    btn.addEventListener('click', function () { showToast(btn.getAttribute('data-toast')); });
  });

  var year = document.getElementById('admin-year');
  if (year) { year.textContent = String(new Date().getFullYear()); }

  var PLAN_KEY = 'ieba_plano_progresso';
  function planState() {
    try { return JSON.parse(localStorage.getItem(PLAN_KEY) || '{}'); } catch (err) { return {}; }
  }
  function refreshPlans() {
    var state = planState();
    var totalDone = 0, totalQuarters = 0;
    document.querySelectorAll('[data-plan-dept]').forEach(function (dept) {
      var slug = dept.getAttribute('data-plan-dept');
      var quarters = dept.querySelectorAll('[data-plan-quarter]');
      var done = 0;
      quarters.forEach(function (q) {
        var key = slug + '_' + q.getAttribute('data-plan-quarter');
        var status = state[key] || q.getAttribute('data-default-status');
        var badge = q.querySelector('.a-badge');
        if (badge) { badge.textContent = status; badge.className = 'a-badge ' + (status === 'Concluído' ? 'green' : status === 'Em curso' ? 'gold' : 'gray'); }
        if (status === 'Concluído') { done++; }
      });
      if (!quarters.length) { return; }
      var pct = Math.round(done / quarters.length * 100);
      var label = dept.querySelector('[data-plan-pct]');
      var bar = dept.querySelector('.a-progress span');
      if (label) { label.textContent = pct + '%'; }
      if (bar) { bar.style.width = pct + '%'; }
      totalDone += done; totalQuarters += quarters.length;
      var line = document.querySelector('[data-dept-bar="' + slug + '"]');
      if (line) {
        var lb = line.querySelector('.a-progress span');
        var lp = line.querySelector('[data-dept-pct]');
        if (lb) { lb.style.width = pct + '%'; }
        if (lp) { lp.textContent = pct + '%'; }
      }
    });
    if (totalQuarters) {
      var overall = Math.round(totalDone / totalQuarters * 100);
      var ol = document.getElementById('plan-overall');
      var ring = document.getElementById('plan-overall-ring');
      if (ol) { ol.textContent = overall + '%'; }
      if (ring) { ring.style.background = 'conic-gradient(var(--a-accent) ' + overall + '%, #E9EEF1 0)'; }
    }
  }
  refreshPlans();
  document.querySelectorAll('[data-plan-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var state = planState();
      var badge = btn.closest('.a-plan-quarter').querySelector('.a-badge');
      var current = badge ? badge.textContent : 'Pendente';
      state[btn.getAttribute('data-plan-toggle')] = current === 'Concluído' ? 'Pendente' : 'Concluído';
      localStorage.setItem(PLAN_KEY, JSON.stringify(state));
      showToast('Estado do trimestre atualizado.');
      refreshPlans();
    });
  });

  function openEdit(kind, modalId, id) {
    var modal = document.getElementById(modalId);
    if (!modal) { return; }
    function apply(item) {
      if (!item) { showToast('Registo não encontrado.'); return; }
      fillModal(modal, item);
      modal.setAttribute('data-edit-id', id);
      modal.classList.add('open');
    }
    if (fbReady()) {
      IEBAFirebase.data.get(COLLECTIONS[kind] || kind, id).then(apply).catch(function () { apply(null); });
    } else if (window.IEBAStore) {
      apply(IEBAStore.find(LOCAL_KEYS[COLLECTIONS[kind] || kind] || kind, id));
    }
  }

  window.IEBAAdmin = {
    isAdmin: function () { var s = getSession(); return !!(s && s.role === 'admin'); },
    addToGeneral: function (collection, id) {
      var session = getSession();
      if (!session || session.role !== 'admin') { showToast('Só o administrador geral pode adicionar eventos aos eventos gerais.'); return; }
      var patch = { general: true, featured: true, status: 'published', publishedAt: new Date().toISOString(), publishedBy: session.uid || 'local' };
      function done() { logAudit('Adicionou evento aos eventos gerais', id, 'Sucesso'); reloadLater('Evento adicionado aos eventos gerais na ordem de publicação.'); }
      if (fbReady()) { IEBAFirebase.data.update(collection || 'events', id, patch).then(done).catch(function () { showToast('Erro ao adicionar aos eventos gerais.'); }); }
      else { IEBAStore.update(LOCAL_KEYS[collection || 'events'] || collection || 'events', id, patch); done(); }
    },
    editEvent: function (id) { openEdit('eventos', 'modal-evento-edit', id); },
    editMinistryEvent: function (id) { openEdit('ministryEvents', 'modal-ministry-event-edit', id); },
    editMessage: function (id) { openEdit('contactos', 'modal-message-edit', id); },
    editFieldUpdate: function (id) { openEdit('fieldUpdates', 'modal-field-update-edit', id); },
    editAtividade: function (id) { openEdit('atividades', 'modal-atividade-edit', id); },
    editComunicado: function (id) { openEdit('comunicados', 'modal-comunicado-edit', id); },
    editUser: function (id) { openEdit('utilizadores', 'modal-user-edit', id); },
    editMidia: function (id) { openEdit('midia', 'modal-midia-edit', id); },
    openPrayer: function (id) { openEdit('pedidos', 'modal-pedido', id); },
    publishItem: function (collection, id) {
      var patch = { status: 'published', publishedAt: new Date().toISOString(), publishedBy: fbReady() ? IEBAFirebase.auth.currentUser.uid : 'local' };
      function done() { logAudit('Publicou ' + collection, id, 'Sucesso'); reloadLater('Publicação aprovada e visível no site.'); }
      if (fbReady()) { IEBAFirebase.data.update(collection, id, patch).then(done).catch(function () { showToast('Erro ao publicar.'); }); }
      else { IEBAStore.update(LOCAL_KEYS[collection] || collection, id, patch); done(); }
    },
    toggleFeatured: function (collection, id, current) {
      function done() { logAudit('Alterou destaque de ' + collection, id, 'Sucesso'); reloadLater('Destaque atualizado.'); }
      if (fbReady()) { IEBAFirebase.data.update(collection, id, { featured: !current }).then(done).catch(function () { showToast('Erro ao atualizar.'); }); }
      else { IEBAStore.update(LOCAL_KEYS[collection] || collection, id, { featured: !current }); done(); }
    },
    setProgress: function (collection, id, pct) {
      var value = Math.max(0, Math.min(100, Number(pct) || 0));
      function done() { logAudit('Atualizou progresso', id, String(value) + '%'); reloadLater(); }
      if (fbReady()) { IEBAFirebase.data.update(collection || 'projects', id, { progress: value, updatedAt: new Date().toISOString() }).then(done).catch(function () { showToast('Erro ao atualizar o progresso.'); }); }
      else { IEBAStore.update(LOCAL_KEYS[collection || 'projects'] || 'projetos', id, { progress: value }); done(); }
    },
    toggleMinistryStatus: function (collection, id, current) {
      var next = current === 'Ativo' ? 'Desativado' : 'Ativo';
      function done() { logAudit('Alterou estado do ministério', id, next); reloadLater(); }
      if (fbReady()) { IEBAFirebase.data.update(collection || 'ministries', id, { status: next }).then(done).catch(function () { showToast('Erro ao alterar o estado.'); }); }
      else { IEBAStore.update(LOCAL_KEYS[collection || 'ministries'] || 'ministerios', id, { status: next }); done(); }
    },
    setPrayerStatus: function (collection, id, status) {
      function done() { logAudit('Atualizou pedido de oração', id, status); reloadLater(); }
      if (fbReady()) { IEBAFirebase.data.update(collection || 'prayerRequests', id, { status: status, updatedAt: new Date().toISOString() }).then(done).catch(function () { showToast('Erro ao atualizar o pedido.'); }); }
      else { IEBAStore.update(LOCAL_KEYS[collection || 'prayerRequests'] || 'pedidos', id, { status: status, updatedAt: new Date().toISOString() }); done(); }
    },
    markRead: function (collection, id) {
      function done() { logAudit('Marcou como lido', id, 'Sucesso'); reloadLater('Mensagem marcada como lida.'); }
      if (fbReady()) { IEBAFirebase.data.update(collection, id, { status: 'Lido', readAt: new Date().toISOString() }).then(done).catch(function () { showToast('Erro ao marcar como lido.'); }); }
      else { IEBAStore.update(LOCAL_KEYS[collection] || collection, id, { status: 'Lido', readAt: new Date().toISOString() }); done(); }
    },
    toggleVisible: function (collection, id, current) {
      function done() { reloadLater('Visibilidade atualizada.'); }
      if (fbReady()) { IEBAFirebase.data.update(collection, id, { visible: !current }).then(done).catch(function () { showToast('Erro ao atualizar.'); }); }
      else { IEBAStore.update(LOCAL_KEYS[collection] || collection, id, { visible: !current }); done(); }
    },
    removeItem: function (collection, id) {
      function done() { logAudit('Removeu registo de ' + collection, id, 'Sucesso'); reloadLater('Registo removido.'); }
      if (fbReady()) { IEBAFirebase.data.remove(collection, id).then(done).catch(function () { showToast('Erro ao remover.'); }); }
      else { IEBAStore.remove(LOCAL_KEYS[collection] || collection, id); done(); }
    }
  };

  document.querySelectorAll('[data-logout]').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      if (window.confirm('Terminar a sessão?')) {
        function sair() {
          localStorage.removeItem(SESSION_KEY);
          window.location.href = 'login.html';
        }
        if (window.IEBAFirebase && IEBAFirebase.enabled && IEBAFirebase.sdk) {
          IEBAFirebase.sdk.auth.signOut(IEBAFirebase.auth).then(sair).catch(sair);
        } else { sair(); }
      }
    });
  });
})();
