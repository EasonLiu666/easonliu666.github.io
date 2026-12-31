/* 自定义片段：在浏览器内用 ffmpeg.wasm 对 1 分钟原画小段做无损剪取（stream copy，不重编码）
 * 用法见 index.html 内联脚本：VideoTrim.trim({ start, end, onStage, onProgress }) -> Promise<{blob, filename, size}>
 */
(function () {
  'use strict';

  var REL_BASE = 'https://github.com/EasonLiu666/easonliu666.github.io/releases/download/clips-2027/';
  var PROXIES = ['https://gh-proxy.com/', 'https://ghproxy.cfd/'];
  var FF_DIR = 'ffmpeg/';
  var MAX_DUR = 300;            // 自定义片段最长 5 分钟
  var MAX_CHUNKS_KEPT = 3;      // 会话内缓存最近 3 个小段（约 70 MB）

  // 剪取引擎资源（约 32 MB 的 ffmpeg-core.wasm）：优先国内 npm 镜像，失败回退到本站 Pages 上的副本
  var WASM_SIZE = 32232419;
  var CORE_JS_SOURCES = [
    'https://registry.npmmirror.com/@ffmpeg/core/0.12.10/files/dist/umd/ffmpeg-core.js'
  ];
  var WASM_SOURCES = [
    'https://registry.npmmirror.com/@ffmpeg/core/0.12.10/files/dist/umd/ffmpeg-core.wasm'
  ];
  var STALL_MS = 60000;         // 单个下载 60 秒没有任何新数据 → 判定停滞，换通道重试

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hms(sec) {
    sec = Math.max(0, Math.round(sec));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h + ':' + pad(m) + ':' + pad(s);
  }
  function hmsFile(sec) {
    sec = Math.max(0, Math.round(sec));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return pad(h) + '-' + pad(m) + '-' + pad(s);
  }

  // "12:30" / "1:02:30" / "3720"（纯数字=秒） -> 秒；非法 -> NaN
  function parseTime(str) {
    str = String(str == null ? '' : str).trim().replace(/：/g, ':').replace(/[^\d:]/g, '');
    if (!str) return NaN;
    var p = str.split(':');
    if (p.length > 3) return NaN;
    var v = 0;
    for (var i = 0; i < p.length; i++) {
      if (p[i] === '' || !/^\d+$/.test(p[i])) return NaN;
      v = v * 60 + parseInt(p[i], 10);
    }
    return v;
  }

  function withTimeout(promise, ms, msg) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var t = setTimeout(function () {
        if (!done) { done = true; reject(new Error(msg || '超时')); }
      }, ms);
      promise.then(function (v) {
        if (!done) { done = true; clearTimeout(t); resolve(v); }
      }, function (e) {
        if (!done) { done = true; clearTimeout(t); reject(e); }
      });
    });
  }

  // ---------- 流式下载（带进度 / 停滞看门狗） ----------
  function downloadStream(url, expectSize, onProg, signal) {
    return fetch(url, { signal: signal }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var hdr = parseInt(res.headers.get('content-length') || '0', 10) || 0;
      var total = expectSize || hdr;
      if (!res.body || !res.body.getReader) {
        return res.arrayBuffer().then(function (ab) {
          onProg && onProg(ab.byteLength, total, 0);
          return new Uint8Array(ab);
        });
      }
      var reader = res.body.getReader();
      var parts = [], loaded = 0, t0 = performance.now(), lastTick = 0;
      var watchdog = null;
      function arm() {
        if (watchdog) clearTimeout(watchdog);
        watchdog = setTimeout(function () { try { reader.cancel(); } catch (e) {} }, STALL_MS);
      }
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) {
            if (watchdog) clearTimeout(watchdog);
            if (expectSize && loaded !== expectSize) throw new Error('下载中断（' + loaded + '/' + expectSize + '）');
            if (!expectSize && hdr && loaded !== hdr) throw new Error('下载不完整');
            var out = new Uint8Array(loaded), off = 0;
            for (var i = 0; i < parts.length; i++) { out.set(parts[i], off); off += parts[i].length; }
            return out;
          }
          arm();
          parts.push(r.value);
          loaded += r.value.length;
          var now = performance.now();
          if (onProg && (now - lastTick > 150)) {
            lastTick = now;
            onProg(loaded, total, loaded / Math.max(0.001, (now - t0) / 1000));
          }
          return pump();
        }, function (err) {
          if (watchdog) clearTimeout(watchdog);
          throw err;
        });
      }
      arm();
      return pump();
    });
  }

  // ---------- 引擎 ----------
  var enginePromise = null;
  var wasmBytes = null, wasmBlobUrl = null;
  var lastLogs = [];

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('加载剪取脚本失败')); };
      document.head.appendChild(s);
    });
  }

  function ensureEngine(onProg) {
    if (!enginePromise) {
      enginePromise = (function () {
        var libPromise = null;
        function loadLib() {
          if (!libPromise) {
            libPromise = withTimeout(loadScript(FF_DIR + 'ffmpeg.js'), 20000, '加载剪取脚本超时').catch(function (e) {
              libPromise = null; throw e;
            });
          }
          return libPromise;
        }
        function getWasm() {
          if (wasmBytes) return Promise.resolve(wasmBytes);
          var srcs = WASM_SOURCES.concat([new URL(FF_DIR + 'ffmpeg-core.wasm', location.href).href]);
          var i = 0, lastErr = null;
          function tryNext() {
            if (i >= srcs.length) return Promise.reject(lastErr || new Error('剪取引擎下载失败'));
            return downloadStream(srcs[i++], WASM_SIZE, function (loaded, total, speed) {
              try { onProg && onProg(loaded, total, speed); } catch (e) {}
            }).catch(function (err) { lastErr = err; return tryNext(); });
          }
          return tryNext().then(function (b) { wasmBytes = b; return b; });
        }
        function tryLoad(ci) {
          var cores = CORE_JS_SOURCES.concat([new URL(FF_DIR + 'ffmpeg-core.js', location.href).href]);
          if (ci >= cores.length) return Promise.reject(new Error('剪取引擎初始化失败'));
          var ff = new window.FFmpegWASM.FFmpeg();
          ff.on('log', function (e) {
            if (e && e.message) { lastLogs.push(e.message); if (lastLogs.length > 20) lastLogs.shift(); }
          });
          return withTimeout(ff.load({ coreURL: cores[ci], wasmURL: wasmBlobUrl }), 25000, '引擎初始化超时')
            .then(function () { return ff; })
            .catch(function () { try { ff.terminate(); } catch (x) {} return tryLoad(ci + 1); });
        }
        return loadLib().then(getWasm).then(function (bytes) {
          if (!wasmBlobUrl) wasmBlobUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/wasm' }));
          return tryLoad(0);
        });
      })();
      enginePromise.catch(function () { enginePromise = null; });
    }
    return enginePromise;
  }

  // ---------- 原片小段下载（多通道重试 + 会话缓存） ----------
  var memCache = {}, memOrder = [];

  function downloadChunk(c, opts, onProg) {
    if (opts.urlFor) return downloadStream(opts.urlFor(c), c.size, onProg, opts.signal);
    if (memCache[c.name]) return Promise.resolve(memCache[c.name]);
    var i = 0, lastErr = null;
    function next() {
      if (i >= PROXIES.length) return Promise.reject(lastErr || new Error('原片小段下载失败'));
      var url = PROXIES[i++] + REL_BASE + c.name;
      return downloadStream(url, c.size, onProg, opts.signal).catch(function (err) {
        if (opts.signal && opts.signal.aborted) throw err;
        lastErr = err;
        return next();
      });
    }
    return next().then(function (data) {
      memCache[c.name] = data;
      memOrder.push(c.name);
      while (memOrder.length > MAX_CHUNKS_KEPT) delete memCache[memOrder.shift()];
      return data;
    });
  }

  function cleanup(ff, count) {
    var jobs = [];
    for (var k = 0; k < count; k++) jobs.push(ff.deleteFile('in' + k + '.mp4').catch(function () {}));
    jobs.push(ff.deleteFile('list.txt').catch(function () {}));
    jobs.push(ff.deleteFile('out.mp4').catch(function () {}));
    return Promise.all(jobs);
  }

  // ---------- 剪取 ----------
  function trim(opts) {
    opts = opts || {};
    var S = Number(opts.start), E = Number(opts.end);
    var stage = opts.onStage || function () {};
    var chunks = opts.chunks || (window.VideoTrim && VideoTrim.chunks) || [];
    var signal = opts.signal;

    if (!(E > S)) return Promise.reject(new Error('结束时间必须晚于开始时间'));
    if (E - S > MAX_DUR) return Promise.reject(new Error('自定义片段最长 ' + (MAX_DUR / 60) + ' 分钟'));

    var need = [];
    for (var k = 0; k < chunks.length; k++) {
      var c = chunks[k];
      if (c.start < E && c.start + c.dur > S) need.push(c);
    }
    if (!need.length) return Promise.reject(new Error('时间超出视频范围'));

    var totalBytes = 0;
    need.forEach(function (c) { totalBytes += c.size; });
    var doneBytes = 0, datas = [], ff = null;

    stage({ stage: 'engine', text: '正在加载剪取引擎（首次约 32 MB，之后走浏览器缓存）…' });
    return ensureEngine(function (loaded, total, speed) {
      try {
        opts.onProgress && opts.onProgress({ phase: 'engine', loaded: loaded, total: total, speed: speed });
      } catch (e) {}
    }).then(function (engine) {
      ff = engine;
      stage({ stage: 'fetch', text: '正在下载原片小段…' });
      var seq = Promise.resolve();
      need.forEach(function (c, idx) {
        seq = seq.then(function () {
          if (signal && signal.aborted) throw new DOMException('aborted', 'AbortError');
          return downloadChunk(c, opts, function (loaded, tot, speed) {
            try {
              opts.onProgress && opts.onProgress({
                phase: 'fetch', index: idx + 1, count: need.length,
                loaded: doneBytes + loaded, total: totalBytes, speed: speed
              });
            } catch (e) {}
          }).then(function (d) { datas.push(d); doneBytes += c.size; });
        });
      });
      return seq;
    }).then(function () {
      stage({ stage: 'cut', text: '正在剪取（无损直拷，不重编码）…' });
      var w = Promise.resolve();
      datas.forEach(function (d, idx) {
        w = w.then(function () { return ff.writeFile('in' + idx + '.mp4', d); });
      });
      return w;
    }).then(function () {
      var lines = [];
      need.forEach(function (c, idx) {
        lines.push("file 'in" + idx + ".mp4'");
        var inPt = (idx === 0) ? Math.max(0, S - c.start) : 0;
        var outPt = Math.min(c.dur, E - c.start);
        if (inPt > 0.05) lines.push('inpoint ' + inPt.toFixed(3));
        if (outPt < c.dur - 0.05) lines.push('outpoint ' + outPt.toFixed(3));
      });
      return ff.writeFile('list.txt', lines.join('\n') + '\n');
    }).then(function () {
      lastLogs = [];
      return ff.exec(['-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0',
        '-i', 'list.txt', '-c', 'copy', '-avoid_negative_ts', 'make_zero', '-movflags', '+faststart', 'out.mp4']);
    }).then(function (code) {
      if (typeof code === 'number' && code !== 0) {
        throw new Error('ffmpeg 剪取失败' + (lastLogs.length ? '：' + lastLogs[lastLogs.length - 1] : '（' + code + '）'));
      }
      return ff.readFile('out.mp4');
    }).then(function (out) {
      var blob = new Blob([out], { type: 'video/mp4' });
      var filename = opts.filename || ('飞杨八班_2027元旦联欢会_片段_' + hmsFile(S) + '-' + hmsFile(E) + '.mp4');
      cleanup(ff, need.length);
      return { blob: blob, filename: filename, size: blob.size, start: S, end: E };
    }).catch(function (err) {
      if (ff) cleanup(ff, need.length);
      throw err;
    });
  }

  window.VideoTrim = {
    chunks: [],
    maxDur: MAX_DUR,
    parseTime: parseTime,
    hms: hms,
    hmsFile: hmsFile,
    trim: trim
  };
})();
