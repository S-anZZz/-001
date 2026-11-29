/**
 * ui.js —— add work 组件层（P1）
 *
 * 目标：把散落在 app.js 里的手写 HTML 收敛成可复用组件。
 * 约定：
 *   1. 函数返回真实 DOM（不拼字符串），调用方 replaceChildren 挂载；
 *   2. 只在组件内部做转义与无障碍属性，业务侧不再关心 aria；
 *   3. 视觉全部走 hig.css 的 token / 类名，不写内联颜色。
 */
(function (global) {
  'use strict';

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** 基础元素工厂：el('div', {class:'x'}, child1, 'text') */
  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'html') node.innerHTML = v;
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'dataset') Object.assign(node.dataset, v);
      else node.setAttribute(k, v === true ? '' : v);
    });
    children.flat().forEach((c) => {
      if (c === null || c === undefined || c === false) return;
      node.append(c.nodeType ? c : document.createTextNode(String(c)));
    });
    return node;
  }

  // ---------- Button ----------
  function Button({ label, variant = 'secondary', size = 'md', icon, onClick, disabled, loading, type = 'button', ariaLabel } = {}) {
    const btn = el('button', {
      class: `btn btn--${variant} btn--${size}`,
      type,
      disabled: disabled || loading,
      'aria-label': ariaLabel,
      'aria-busy': loading ? 'true' : null,
    });
    if (icon) btn.append(el('span', { class: 'btn__icon', 'aria-hidden': 'true', text: icon }));
    btn.append(el('span', { class: 'btn__label', text: label }));
    if (loading) btn.append(el('span', { class: 'btn__spinner', 'aria-hidden': 'true' }));
    if (onClick) {
      btn.addEventListener('click', async (e) => {
        if (btn.dataset.busy === '1') return;            // 防重复提交
        btn.dataset.busy = '1';
        btn.classList.add('is-loading');
        try { await onClick(e, btn); } finally {
          btn.dataset.busy = '0';
          btn.classList.remove('is-loading');
        }
      });
    }
    return btn;
  }

  // ---------- Field / Input ----------
  let fieldSeq = 0;
  function Field({ label, hint, error, type = 'text', value = '', placeholder = '', required, name, onInput, rows } = {}) {
    const id = `f-${++fieldSeq}`;
    const control = rows
      ? el('textarea', { id, name, rows, placeholder, required: required ? true : null, class: error ? 'is-invalid' : null })
      : el('input', { id, name, type, value, placeholder, required: required ? true : null, class: error ? 'is-invalid' : null });
    if (control.tagName === 'TEXTAREA') control.value = value;
    if (onInput) control.addEventListener('input', onInput);
    const wrap = el('div', { class: 'field' },
      el('label', { for: id, text: label }),
      control);
    if (hint || error) {
      const msg = el('p', { class: `field__hint${error ? ' is-error' : ''}`, id: `${id}-hint`, text: error || hint });
      control.setAttribute('aria-describedby', `${id}-hint`);
      wrap.append(msg);
    }
    if (error) control.setAttribute('aria-invalid', 'true');
    wrap.control = control;
    return wrap;
  }

  // ---------- Badge ----------
  const STATUS_MAP = {
    submitted: ['待查看', 'neutral'], viewed: ['已查看', 'info'],
    interview: ['面试中', 'warn'], accepted: ['已录用', 'ok'], rejected: ['未通过', 'bad'],
    active: ['正常', 'ok'], banned: ['已停用', 'bad'], pending: ['待审核', 'warn'],
    published: ['在招', 'ok'], offline: ['已下架', 'neutral'],
  };
  function StatusBadge(status, text) {
    const [label, tone] = STATUS_MAP[status] || [text || status, 'neutral'];
    return el('span', { class: `badge badge--${tone}`, dataset: { s: status }, text: label });
  }
  function Badge(text, tone = 'neutral') {
    return el('span', { class: `badge badge--${tone}`, text });
  }

  // ---------- Card ----------
  function Card({ title, subtitle, actions, body, padding = true } = {}) {
    const card = el('section', { class: 'card' });
    if (title || actions) {
      card.append(el('div', { class: 'card-head' },
        el('div', { class: 'card-head__text' },
          el('h3', { class: 'card-head__title', text: title || '' }),
          subtitle ? el('p', { class: 'card-head__sub', text: subtitle }) : null),
        actions ? el('div', { class: 'card-head__actions' }, actions) : null));
    }
    const bodyEl = el('div', { class: `card-body${padding ? '' : ' card-body--flush'}` }, body || null);
    card.append(bodyEl);
    card.body = bodyEl;
    return card;
  }


  // ---------- WheelPicker（滚轮选择：日期 / 小时 / 分钟） ----------
  const WHEEL_ITEM_H = 36;
  function WheelPicker({ columns = [], onChange } = {}) {
    const wrap = el('div', { class: 'wheel', role: 'group' });
    const cols = [];
    columns.forEach((col) => {
      const node = el('div', { class: 'wheel__col', tabindex: '0', role: 'listbox', 'aria-label': col.label || '' });
      // 上下留白，让首尾选项也能滚到中间
      node.append(el('div', { class: 'wheel__pad', 'aria-hidden': 'true' }));
      const items = (col.options || []).map((opt, i) => {
        const item = el('div', {
          class: 'wheel__item', role: 'option', dataset: { index: String(i) },
          text: typeof opt === 'string' ? opt : opt.label,
        });
        if (typeof opt !== 'string') item.dataset.value = String(opt.value);
        item.addEventListener('click', () => { node.scrollTo({ top: i * WHEEL_ITEM_H, behavior: 'smooth' }); });
        node.append(item);
        return item;
      });
      node.append(el('div', { class: 'wheel__pad', 'aria-hidden': 'true' }));
      let selected = 0;                                   // 当前选中下标（状态优先，滚动只是同步它）
      const readIndex = () => Math.max(0, Math.min(items.length - 1, Math.round(node.scrollTop / WHEEL_ITEM_H)));
      const applySelected = (i) => {
        selected = Math.max(0, Math.min(items.length - 1, i));
        items.forEach((it, idx) => it.classList.toggle('is-active', idx === selected));
        node.setAttribute('aria-activedescendant', items[selected]?.id || '');
      };
      applySelected(0);
      const sync = () => {
        applySelected(readIndex());
        if (onChange) onChange(getValues());
      };
      let t = null;
      node.addEventListener('scroll', () => { clearTimeout(t); t = setTimeout(sync, 60); }, { passive: true });
      // 键盘：上下键微调
      node.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const i = readIndex() + (e.key === 'ArrowDown' ? 1 : -1);
        node.scrollTo({ top: Math.max(0, Math.min(items.length - 1, i)) * WHEEL_ITEM_H, behavior: 'smooth' });
      });
      cols.push({ node, items, readIndex, col, get selected() { return selected; }, set selected(v) { applySelected(v); node.scrollTop = v * WHEEL_ITEM_H; } });
      wrap.append(el('div', { class: 'wheel__group' }, node, el('span', { class: 'wheel__label', text: col.label || '' })));
    });

    function getValues() {
      const out = {};
      cols.forEach(({ items, selected, col }) => {
        const it = items[selected] || items[0];
        out[col.key] = it ? (it.dataset.value ?? it.textContent) : undefined;
      });
      return out;
    }
    function setIndex(key, index) {
      const c = cols.find((x) => x.col.key === key);
      if (c) c.selected = index;
    }
    wrap.getValues = getValues;
    wrap.setIndex = setIndex;
    wrap.sync = () => cols.forEach((c) => { c.node.dispatchEvent(new Event('scroll')); });
    return wrap;
  }

  // ---------- DataTable ----------
  function DataTable({ columns = [], rows = [], loading, empty = '暂无数据', rowKey } = {}) {
    const wrap = el('div', { class: 'table-scroll' });
    if (loading) {
      wrap.append(el('div', { class: 'skeleton skeleton-row' }), el('div', { class: 'skeleton skeleton-row' }), el('div', { class: 'skeleton skeleton-row' }));
      return wrap;
    }
    if (!rows.length) return EmptyState({ title: empty });
    const table = el('table', { class: 'grid' });
    const thead = el('thead'); const trh = el('tr');
    columns.forEach((c) => trh.append(el('th', { scope: 'col', text: c.title })));
    thead.append(trh); table.append(thead);
    const tbody = el('tbody');
    rows.forEach((row) => {
      const tr = el('tr', rowKey ? { dataset: { key: rowKey(row) } } : {});
      columns.forEach((c) => {
        const td = el('td');
        const v = c.render ? c.render(row) : row[c.key];
        td.append(v && v.nodeType ? v : String(v ?? ''));
        tr.append(td);
      });
      tbody.append(tr);
    });
    table.append(tbody); wrap.append(table);
    return wrap;
  }

  // ---------- Modal ----------
  let openModals = 0;
  function Modal({ title, content, actions, onClose, width = 640 } = {}) {
    const prevFocus = document.activeElement;
    const box = el('div', { class: 'modal__box', role: 'dialog', 'aria-modal': 'true', 'aria-label': title || '对话框', style: `width:${width}px` });
    const close = () => {
      mask.remove();
      document.removeEventListener('keydown', onKey);
      openModals = Math.max(0, openModals - 1);
      document.body.classList.toggle('modal-open', openModals > 0);
      if (prevFocus && prevFocus.focus) prevFocus.focus();
      if (onClose) onClose();
    };
    const head = el('div', { class: 'modal__head' },
      el('h3', { class: 'modal__title', text: title || '' }),
      Button({ label: '关闭', variant: 'plain', size: 'sm', ariaLabel: '关闭对话框', onClick: close }));
    const body = el('div', { class: 'modal__body' }, content || null);
    const foot = actions ? el('div', { class: 'modal__foot' }, actions) : null;
    box.append(head, body); if (foot) box.append(foot);

    const mask = el('div', { class: 'modal', role: 'presentation' }, box);
    mask.addEventListener('mousedown', (e) => { if (e.target === mask) close(); });

    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key !== 'Tab') return;
      const focusables = [...box.querySelectorAll('a[href],button:not([disabled]),input,select,textarea,[tabindex]:not([tabindex="-1"])')]
        .filter((n) => n.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0], last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }

    document.addEventListener('keydown', onKey);
    openModals += 1; document.body.classList.add('modal-open');
    document.body.append(mask);
    (box.querySelector('input,textarea,button') || box).focus?.();
    return { close, box };
  }

  // ---------- Confirm（基于 Modal 的 Promise 对话框） ----------
  function confirm({ title = '请确认', message = '', confirmText = '确定', cancelText = '取消', danger = false } = {}) {
    return new Promise((resolve) => {
      let decided = false;
      const done = (v) => { if (decided) return; decided = true; resolve(v); };
      const modal = Modal({
        title,
        width: 440,
        content: el('p', { class: 'confirm__text', text: message }),
        actions: [
          Button({ label: cancelText, variant: 'secondary', size: 'sm', onClick: () => { done(false); modal.close(); } }),
          Button({ label: confirmText, variant: danger ? 'danger' : 'primary', size: 'sm', onClick: () => { done(true); modal.close(); } }),
        ],
        onClose: () => done(false),
      });
    });
  }

  // ---------- Toast ----------
  function toastHost() {
    let host = document.getElementById('toastHost');
    if (!host) {
      host = el('div', { id: 'toastHost', class: 'toast-host', role: 'status', 'aria-live': 'polite' });
      document.body.append(host);
    }
    return host;
  }
  function Toast(message, tone = 'info', timeout = 3000) {
    const node = el('div', { class: `toast toast--${tone}` }, el('span', { text: message }));
    toastHost().append(node);
    requestAnimationFrame(() => node.classList.add('is-in'));
    setTimeout(() => { node.classList.remove('is-in'); setTimeout(() => node.remove(), 200); }, timeout);
    return node;
  }

  // ---------- Empty / Skeleton / Section ----------
  function EmptyState({ icon = '◇', title = '暂无数据', hint, action } = {}) {
    return el('div', { class: 'empty-state' },
      el('span', { class: 'empty-state__icon', 'aria-hidden': 'true', text: icon }),
      el('b', { text: title }),
      hint ? el('span', { text: hint }) : null,
      action || null);
  }
  const Skeleton = (variant = 'row') => el('div', { class: `skeleton skeleton-${variant}`, 'aria-hidden': 'true' });
  function Section({ title, desc, actions, children } = {}) {
    return el('section', { class: 'sec' },
      el('header', { class: 'sec__head' },
        el('div', null, el('h2', { class: 'sec__title', text: title }), desc ? el('p', { class: 'sec__desc', text: desc }) : null),
        actions ? el('div', { class: 'sec__actions' }, actions) : null),
      el('div', { class: 'sec__body' }, children || null));
  }

  // ---------- 主题（复用 app.js 的键，画廊页也能切换） ----------
  function applyTheme(mode) {
    const root = document.documentElement;
    if (!mode || mode === 'system') root.removeAttribute('data-theme');
    else root.dataset.theme = mode;
    const btn = document.getElementById('themeToggle');
    if (btn) {
      const dark = mode === 'dark' || (mode !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
      btn.textContent = dark ? '☾' : '☀';
    }
  }
  function bindTheme() {
    applyTheme(localStorage.getItem('aw-theme') || 'system');
    document.addEventListener('click', (e) => {
      if (!e.target.closest || !e.target.closest('#themeToggle')) return;
      const cur = document.documentElement.dataset.theme || 'system';
      const darkNow = cur === 'dark' || (cur === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
      const next = darkNow ? 'light' : 'dark';
      localStorage.setItem('aw-theme', next);
      applyTheme(next);
    });
  }

  global.UI = { esc, el, Button, Field, Badge, StatusBadge, Card, DataTable, Modal, confirm, Toast, EmptyState, Skeleton, Section, WheelPicker, applyTheme, bindTheme };
})(window);
