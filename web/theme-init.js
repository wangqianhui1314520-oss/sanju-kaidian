/* 三句开店 · 主题初始化：赶在页面渲染前定下浅色/深色，避免先白后暗闪一下。
   优先级：手动选过（localStorage）> 系统偏好（prefers-color-scheme）> 浅色。
   只写 data-theme / data-theme-src 两个属性，样式全部由 theme.css 负责。 */
(function () {
  'use strict';
  var KEY = 'santou_theme';

  function system() {
    try {
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch (e) {
      return 'light';
    }
  }

  var saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) { saved = null; }
  var user = saved === 'light' || saved === 'dark';
  var root = document.documentElement;
  root.setAttribute('data-theme', user ? saved : system());
  root.setAttribute('data-theme-src', user ? 'user' : 'system');
})();
