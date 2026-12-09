/*!
 * GrabZone dialogs — replaces every native prompt() / confirm() / alert().
 *
 *   GZDialogs.confirm(message, opts)  -> Promise<boolean>
 *   GZDialogs.prompt(message, opts)   -> Promise<string|null>
 *   GZDialogs.alert(message, opts)    -> Promise<void>
 *   GZDialogs.notify(message, type)   -> void   (toast: success | error | info)
 *   GZDialogs.busy(element, on)       -> void   (disable + spinner)
 *
 * Accessible by default: role=dialog, aria-modal, focus trap, Esc cancels,
 * Enter confirms, focus returns to the element that opened it.
 * Deliberately never falls back to a native dialog.
 */
(function () {
  'use strict';
  if (window.GZDialogs) return;

  var STACK_ID = 'gzd-stack';
  var queue = [];
  var active = null;

  document.addEventListener('keydown', function (e) {
    if (active && typeof active.onKey === 'function') active.onKey(e);
  }, true);

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function stack() {
    var s = document.getElementById(STACK_ID);
    if (!s) {
      s = el('div', 'gzd-stack');
      s.id = STACK_ID;
      s.setAttribute('aria-live', 'polite');
      document.body.appendChild(s);
    }
    return s;
  }

  function focusables(root) {
    return Array.prototype.slice
      .call(root.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'))
      .filter(function (n) { return !n.disabled && n.offsetParent !== null; });
  }

  /* ---------------------------------------------------------------- toasts */
  function notify(message, type) {
    var kind = type === 'error' ? 'error' : type === 'success' ? 'success' : 'info';
    var wrap = stack();
    var toast = el('div', 'gzd-toast gzd-toast-' + kind);
    toast.setAttribute('role', kind === 'error' ? 'alert' : 'status');

    var icon = el('span', 'gzd-toast-icon', kind === 'error' ? '!' : kind === 'success' ? '✓' : 'i');
    var body = el('span', 'gzd-toast-text', String(message == null ? '' : message));
    var close = el('button', 'gzd-toast-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Dismiss notification');

    function drop() {
      toast.classList.add('gzd-out');
      setTimeout(function () { toast.remove(); }, 220);
    }
    close.addEventListener('click', drop);

    toast.appendChild(icon);
    toast.appendChild(body);
    toast.appendChild(close);
    wrap.appendChild(toast);

    var ms = kind === 'error' ? 8000 : 4200;
    var timer = setTimeout(drop, ms);
    toast.addEventListener('mouseenter', function () { clearTimeout(timer); });
    return toast;
  }

  /* --------------------------------------------------------------- modals */
  function build(opts) {
    var overlay = el('div', 'gzd-overlay');
    var card = el('div', 'gzd-card gzd-card-' + (opts.kind || 'default'));
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'gzd-title');

    if (opts.title) {
      var head = el('div', 'gzd-head');
      var h = el('h2', 'gzd-title', opts.title);
      h.id = 'gzd-title';
      head.appendChild(h);
      card.appendChild(head);
    } else {
      var srTitle = el('h2', 'gzd-title gzd-sr', opts.ariaLabel || 'GrabZone');
      srTitle.id = 'gzd-title';
      card.appendChild(srTitle);
    }

    var body = el('div', 'gzd-body');
    if (opts.message) body.appendChild(el('p', 'gzd-message', opts.message));
    card.appendChild(body);

    var field = null;
    if (opts.kind === 'prompt') {
      var fieldWrap = el('div', 'gzd-field');
      if (opts.label) {
        var lab = el('label', 'gzd-label', opts.label);
        lab.setAttribute('for', 'gzd-input');
        fieldWrap.appendChild(lab);
      }
      field = el('input', 'gzd-input');
      field.id = 'gzd-input';
      field.type = opts.inputType || 'text';
      if (opts.value != null) field.value = String(opts.value);
      if (opts.placeholder) field.placeholder = opts.placeholder;
      if (opts.inputMode) field.inputMode = opts.inputMode;
      if (opts.autocomplete) field.autocomplete = opts.autocomplete;
      fieldWrap.appendChild(field);
      var err = el('div', 'gzd-error');
      err.id = 'gzd-error';
      err.setAttribute('role', 'alert');
      fieldWrap.appendChild(err);
      card.appendChild(fieldWrap);
    }

    var actions = el('div', 'gzd-actions');
    var cancel = null;
    if (opts.cancelText !== false) {
      cancel = el('button', 'gzd-btn gzd-btn-ghost', opts.cancelText || 'Cancel');
      cancel.type = 'button';
      actions.appendChild(cancel);
    }
    var ok = el('button', 'gzd-btn gzd-btn-primary' + (opts.danger ? ' gzd-btn-danger' : ''), opts.confirmText || 'Confirm');
    ok.type = 'button';
    actions.appendChild(ok);
    card.appendChild(actions);

    overlay.appendChild(card);
    return { overlay: overlay, card: card, ok: ok, cancel: cancel, field: field, err: card.querySelector('.gzd-error') };
  }

  function open(opts) {
    return new Promise(function (resolve) {
      var ui = build(opts);
      var opener = document.activeElement;
      document.documentElement.classList.add('gzd-locked');
      document.body.appendChild(ui.overlay);
      requestAnimationFrame(function () { ui.card.classList.add('gzd-in'); });

      active = { ui: ui, resolve: resolve, opts: opts, onKey: null };

      function close(result) {
        if (!active) return;
        active = null;
        ui.card.classList.remove('gzd-in');
        ui.overlay.classList.add('gzd-out');
        document.documentElement.classList.remove('gzd-locked');
        setTimeout(function () {
          ui.overlay.remove();
          if (opener && typeof opener.focus === 'function') { try { opener.focus(); } catch (e) {} }
        }, 200);
        resolve(result);
      }

      function submit() {
        if (opts.kind === 'prompt') {
          var raw = ui.field.value;
          var value = opts.trim === false ? raw : raw.trim();
          if (opts.required && !value) {
            ui.err.textContent = opts.requiredMessage || 'This field is required.';
            ui.field.classList.add('gzd-invalid');
            ui.field.focus();
            return;
          }
          if (typeof opts.validate === 'function') {
            var problem = opts.validate(value);
            if (problem) {
              ui.err.textContent = problem;
              ui.field.classList.add('gzd-invalid');
              ui.field.focus();
              return;
            }
          }
          close(value);
          return;
        }
        close(true);
      }

      ui.ok.addEventListener('click', submit);
      if (ui.cancel) ui.cancel.addEventListener('click', function () { close(false); });
      ui.overlay.addEventListener('mousedown', function (e) {
        if (e.target === ui.overlay && opts.dismissible !== false) close(false);
      });
      ui.field && ui.field.addEventListener('input', function () {
        ui.field.classList.remove('gzd-invalid');
        ui.err.textContent = '';
      });

      function onKey(e) {
        if (!active) { document.removeEventListener('keydown', onKey, true); return; }
        if (e.key === 'Escape') { e.preventDefault(); close(false); return; }
        if (e.key === 'Enter') {
          if (opts.kind === 'prompt' || document.activeElement !== ui.cancel) { e.preventDefault(); submit(); }
          return;
        }
        if (e.key === 'Tab') {
          var f = focusables(ui.card);
          if (!f.length) return;
          var first = f[0], last = f[f.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      }

      active.onKey = onKey;

      setTimeout(function () {
        if (ui.field) { ui.field.focus(); if (opts.selectText !== false) ui.field.select?.(); }
        else (ui.cancel || ui.ok).focus();
      }, 30);
    });
  }

  function confirmDialog(message, opts) {
    opts = opts || {};
    return open({
      kind: 'confirm',
      title: opts.title || 'Please confirm',
      message: message,
      confirmText: opts.confirmText || 'Confirm',
      cancelText: opts.cancelText || 'Cancel',
      danger: !!opts.danger
    });
  }

  function promptDialog(message, opts) {
    opts = opts || {};
    return open({
      kind: 'prompt',
      title: opts.title || 'Enter a value',
      message: message,
      label: opts.label || '',
      value: opts.value,
      placeholder: opts.placeholder || '',
      inputType: opts.inputType || 'text',
      inputMode: opts.inputMode,
      autocomplete: opts.autocomplete,
      required: opts.required !== false,
      requiredMessage: opts.requiredMessage,
      validate: opts.validate,
      trim: opts.trim,
      confirmText: opts.confirmText || 'Save',
      cancelText: opts.cancelText || 'Cancel',
      danger: !!opts.danger
    });
  }

  function alertDialog(message, opts) {
    opts = opts || {};
    return open({
      kind: 'alert',
      title: opts.title || 'GrabZone',
      message: message,
      confirmText: opts.confirmText || 'OK',
      cancelText: false,
      danger: !!opts.danger
    });
  }

  function busy(element, on) {
    if (!element) return;
    if (on) {
      if (!element.dataset.gzdLabel) element.dataset.gzdLabel = element.textContent || '';
      element.disabled = true;
      element.classList.add('gzd-busy');
      element.setAttribute('aria-busy', 'true');
    } else {
      element.disabled = false;
      element.classList.remove('gzd-busy');
      element.removeAttribute('aria-busy');
      if (element.dataset.gzdLabel) element.textContent = element.dataset.gzdLabel;
    }
  }

  window.GZDialogs = {
    confirm: confirmDialog,
    prompt: promptDialog,
    alert: alertDialog,
    notify: notify,
    busy: busy,
    success: function (m) { notify(m, 'success'); },
    error: function (m) { notify(m, 'error'); },
    info: function (m) { notify(m, 'info'); }
  };
})();
