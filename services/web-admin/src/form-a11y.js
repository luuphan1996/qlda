/* ============================================================================
   QLDA · form-a11y.js — Báo lỗi form ngay tại ô nhập (WCAG 3.3.1 / 3.3.3 / 4.1.3)
   ----------------------------------------------------------------------------
   Không phụ thuộc app.js: nạp trước hay sau app.js đều an toàn (idempotent).
   API công khai: window.FormA11y = { fieldError, clearFieldErrors, formError,
                                      focusFirstInvalid }
   Tự động (không cần app.js gọi):
     · 'invalid' (capture)  → aria-invalid + span.form-a11y-error tiếng Việt
                              + setCustomValidity() tiếng Việt
     · 'input' / 'change'   → xoá lỗi của đúng ô đó
     · MutationObserver     → hộp lỗi [id$="FormError"] / [id$="Error"].form-error
                              có nội dung ⇒ role="alert" + scrollIntoView(center)
     · input[type=number]   → inputmode="decimal" nếu chưa khai báo
   Không dùng window.alert().
   ========================================================================== */
(function () {
  'use strict';
  if (window.FormA11y && window.FormA11y.__qlda) return;

  var MSG_REQUIRED = 'Vui lòng nhập trường này.';
  var MSG_INVALID = 'Giá trị không hợp lệ.';
  var ERROR_SELECTOR = '[id$="FormError"], [id$="Error"].form-error, ' +
    '#taskFormError, #workItemFormError, #currentProgressError, ' +
    '#attendanceFormError, .form-error, .modal-error';
  var seq = 0;

  function viMsg(input) {
    var v = input.validity || {};
    if (v.valueMissing) return MSG_REQUIRED;
    if (v.typeMismatch && input.type === 'email') return 'Địa chỉ email không hợp lệ.';
    if (v.typeMismatch && input.type === 'url') return 'Địa chỉ liên kết không hợp lệ.';
    if (v.patternMismatch) return 'Giá trị không đúng định dạng yêu cầu.';
    if (v.tooShort) return 'Nội dung quá ngắn (cần ít nhất ' + input.minLength + ' ký tự).';
    if (v.tooLong) return 'Nội dung quá dài (tối đa ' + input.maxLength + ' ký tự).';
    if (v.rangeUnderflow) return 'Giá trị nhỏ hơn mức cho phép (' + input.min + ').';
    if (v.rangeOverflow) return 'Giá trị lớn hơn mức cho phép (' + input.max + ').';
    if (v.stepMismatch) return 'Giá trị không khớp bước nhập.';
    if (v.badInput) return 'Vui lòng nhập một số hợp lệ.';
    if (v.customError && input.validationMessage) {
      // thông điệp do chính app.js đặt — giữ nguyên nếu đã là tiếng Việt
      return input.validationMessage;
    }
    return MSG_INVALID;
  }

  function fieldLabel(input) {
    var el = input.closest ? input.closest('label') : null;
    var text = '';
    if (el) {
      var span = el.querySelector('span');
      text = (span ? span.textContent : el.textContent) || '';
    }
    return (input.getAttribute('aria-label') || text || input.getAttribute('placeholder') ||
      input.getAttribute('name') || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  }

  function nextId(input) {
    seq += 1;
    var base = 'a11yErr' + seq + '-' + Date.now().toString(36);
    var id = base;
    var guard = 0;
    while (document.getElementById(id) && guard < 50) {
      guard += 1;
      id = base + '-' + guard;
    }
    return id;
  }

  function describe(input, id) {
    var cur = (input.getAttribute('aria-describedby') || '').trim();
    var parts = cur ? cur.split(/\s+/) : [];
    if (parts.indexOf(id) === -1) parts.push(id);
    input.setAttribute('aria-describedby', parts.join(' '));
  }

  function undescribe(input, id) {
    var cur = (input.getAttribute('aria-describedby') || '').trim();
    if (!cur) return;
    var parts = cur.split(/\s+/).filter(function (t) { return t && t !== id; });
    if (parts.length) input.setAttribute('aria-describedby', parts.join(' '));
    else input.removeAttribute('aria-describedby');
  }

  function visible(el) {
    if (!el || !el.isConnected) return false;
    if (el.closest('.is-hidden, [hidden]')) return false;
    var cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    return el.getClientRects().length > 0;
  }

  /* ---------------- API ---------------- */

  function fieldError(input, msg) {
    if (!input || !input.setAttribute) return null;
    var text = msg || viMsg(input);
    input.setAttribute('aria-invalid', 'true');
    var id = input.getAttribute('data-a11y-error-id');
    var span = id ? document.getElementById(id) : null;
    if (!span) {
      span = document.createElement('span');
      span.className = 'form-a11y-error';
      span.id = id = nextId(input);
      span.setAttribute('data-a11y-for', input.id || '');
      input.setAttribute('data-a11y-error-id', id);
      var anchor = input.parentElement && input.parentElement.tagName === 'LABEL'
        ? input.parentElement
        : input;
      if (anchor.parentNode) anchor.parentNode.insertBefore(span, anchor.nextSibling);
      else return null;
    }
    span.textContent = text;
    describe(input, id);
    return span;
  }

  function clearFieldError(input) {
    if (!input || !input.removeAttribute) return;
    input.removeAttribute('aria-invalid');
    var id = input.getAttribute('data-a11y-error-id');
    if (id) {
      var span = document.getElementById(id);
      if (span && span.parentNode) span.parentNode.removeChild(span);
      undescribe(input, id);
      input.removeAttribute('data-a11y-error-id');
    } else {
      var guess = document.getElementById((input.id || '') + '-a11y-error');
      if (guess && guess.classList.contains('form-a11y-error')) guess.remove();
    }
    try { input.setCustomValidity(''); } catch (e) { /* input không hỗ trợ */ }
  }

  function clearFieldErrors(form) {
    var root = form && form.querySelectorAll ? form : document;
    var bad = root.querySelectorAll('[aria-invalid="true"]');
    for (var i = 0; i < bad.length; i += 1) clearFieldError(bad[i]);
    var spans = root.querySelectorAll('.form-a11y-error');
    for (var j = 0; j < spans.length; j += 1) {
      var span = spans[j];
      if (span.hasAttribute('data-a11y-box')) continue; // hộp lỗi tổng do formError() quản
      var owner = span.id ? root.querySelector('[data-a11y-error-id="' + span.id + '"]') : null;
      if (owner) clearFieldError(owner);
      if (span.parentNode) span.parentNode.removeChild(span);
    }
  }

  function focusFirstInvalid(form) {
    var root = form && form.querySelectorAll ? form : document;
    var list = root.querySelectorAll('[aria-invalid="true"]');
    for (var i = 0; i < list.length; i += 1) {
      if (visible(list[i])) { try { list[i].focus({ preventScroll: false }); return list[i]; } catch (e) {} }
    }
    var native = root.querySelector(':invalid');
    if (native && visible(native)) { try { native.focus(); return native; } catch (e) {} }
    return null;
  }

  function ensureBox(target) {
    if (!target) return null;
    if (target.tagName !== 'FORM') return target;
    var id = (target.id || 'form') + 'A11yError';
    var box = target.querySelector('#' + id);
    if (!box) {
      box = document.createElement('p');
      box.id = id;
      box.className = 'form-error form-a11y-error';
      box.setAttribute('data-a11y-box', '1');
      var actions = target.querySelector('.form-actions, .app-modal-foot');
      if (actions && actions.parentNode) actions.parentNode.insertBefore(box, actions);
      else target.appendChild(box);
    }
    return box;
  }

  function formError(target, msgtext) {
    var box = ensureBox(target);
    if (!box) return null;
    box.setAttribute('role', 'alert');
    box.setAttribute('aria-live', 'assertive');
    box.setAttribute('aria-atomic', 'true');
    box.textContent = msgtext || MSG_INVALID;
    box.classList.remove('is-hidden', 'hidden');
    box.removeAttribute('hidden');
    box.style.display = box.tagName === 'P' ? 'block' : '';
    box.__a11yLastText = msgtext || MSG_INVALID;
    try { box.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { box.scrollIntoView(); }
    var form = box.tagName === 'FORM' ? box : (box.closest ? box.closest('form') : null);
    var first = form ? focusFirstInvalid(form) : null;
    if (!first) {
      if (!box.hasAttribute('tabindex')) box.setAttribute('tabindex', '-1');
      try { box.focus({ preventScroll: true }); } catch (e) {}
    }
    return box;
  }

  /* ---------------- tự động ---------------- */

  // (a) 'invalid' capture — không phụ thuộc việc app.js có gọi checkValidity hay không
  document.addEventListener('invalid', function (event) {
    var input = event.target;
    if (!input || !input.setAttribute) return;
    var text = viMsg(input);
    try { input.setCustomValidity(text); } catch (e) {}
    fieldError(input, text);
  }, true);

  function onChange(event) {
    var input = event.target;
    if (!input || !input.removeAttribute) return;
    if (!input.matches || !input.matches('input, select, textarea')) return;
    if (input.getAttribute('aria-invalid') === 'true' || input.hasAttribute('data-a11y-error-id')) {
      clearFieldError(input);
    }
  }
  document.addEventListener('input', onChange, true);
  document.addEventListener('change', onChange, true);

  // (b) hộp lỗi tổng của form: role=alert + đưa vào vùng nhìn
  var pendingBoxes = [];
  var rafId = 0;

  function syncBox(box) {
    if (!box || !box.textContent) return;
    var text = box.textContent.trim();
    if (!text) return;
    if (box.getAttribute('role') !== 'alert') box.setAttribute('role', 'alert');
    if (!box.getAttribute('aria-live')) box.setAttribute('aria-live', 'assertive');
    if (!box.getAttribute('aria-atomic')) box.setAttribute('aria-atomic', 'true');
    if (box.__a11yLastText === text) return;
    box.__a11yLastText = text;
    if (!visible(box)) return;
    try { box.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    catch (e) { try { box.scrollIntoView(); } catch (e2) {} }
  }

  function flushBoxes() {
    rafId = 0;
    var list = pendingBoxes;
    pendingBoxes = [];
    for (var i = 0; i < list.length; i += 1) syncBox(list[i]);
  }

  function queueBox(box) {
    if (pendingBoxes.indexOf(box) !== -1) return;
    pendingBoxes.push(box);
    if (!rafId) rafId = requestAnimationFrame(flushBoxes);
  }

  function scan(root) {
    var host = root && root.querySelectorAll ? root : document;
    var list = [];
    if (host.nodeType === 1 && host.matches && host.matches(ERROR_SELECTOR)) list.push(host);
    var found = host.querySelectorAll(ERROR_SELECTOR);
    for (var i = 0; i < found.length; i += 1) list.push(found[i]);
    for (var j = 0; j < list.length; j += 1) {
      if (list[j].textContent && list[j].textContent.trim()) queueBox(list[j]);
      else list[j].__a11yLastText = '';
    }
  }

  // (c) inputmode=decimal cho input[type=number] chưa khai báo
  function applyInputMode(root) {
    var host = root && root.querySelectorAll ? root : document;
    var list = host.querySelectorAll('input[type="number"]');
    for (var i = 0; i < list.length; i += 1) {
      if (!list[i].hasAttribute('inputmode')) list[i].setAttribute('inputmode', 'decimal');
    }
  }

  var observer = null;
  function start() {
    applyInputMode(document);
    scan(document);
    if (observer || !document.body) return;
    observer = new MutationObserver(function (records) {
      var needsScan = false;
      for (var i = 0; i < records.length; i += 1) {
        var rec = records[i];
        if (rec.type === 'attributes' && rec.target && rec.target.tagName === 'INPUT') continue;
        needsScan = true;
        if (rec.type === 'childList') {
          for (var k = 0; k < rec.addedNodes.length; k += 1) {
            if (rec.addedNodes[k].nodeType === 1) applyInputMode(rec.addedNodes[k]);
          }
        }
      }
      if (!needsScan) return;
      if (rafId) return; // đã có lần quét dồn trong frame này
      rafId = requestAnimationFrame(function () {
        rafId = 0;
        scan(document);
      });
    });
    observer.observe(document.body, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ['class', 'hidden', 'style'],
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
  // app.js dựng #workItemForm sau khi nạp → quét lại thêm 1 nhịp
  window.addEventListener('load', function () { setTimeout(function () { applyInputMode(document); scan(document); }, 400); });

  window.FormA11y = {
    __qlda: true,
    fieldError: fieldError,
    clearFieldErrors: clearFieldErrors,
    formError: formError,
    focusFirstInvalid: focusFirstInvalid,
    clearFieldError: clearFieldError,
    MSG_REQUIRED: MSG_REQUIRED,
    MSG_INVALID: MSG_INVALID,
  };
})();