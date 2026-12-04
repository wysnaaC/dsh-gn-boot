window.__ModuleLoader__.load({
  id: "dsh-gn-boot",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    var react = require("react");
    var h = react.createElement;

    function routeUrl(route) {
      var base = typeof document !== "undefined" && document.baseURI ? document.baseURI : "http://dsh.internal/";
      var u = new URL(base);
      u.search = "";
      u.hash = "";
      if (!u.pathname.endsWith("/")) u.pathname += "/";
      return new URL(String(route).replace(/^\/+/, ""), u.href);
    }

    async function request(route, options) {
      var response = await fetch(routeUrl("gn-boot/" + route), Object.assign({
        headers: { "content-type": "application/json" }
      }, options || {}));
      var data = null;
      try {
        data = await response.json();
      } catch (error) {
        throw new Error("HTTP " + response.status);
      }
      if (!data || data.ok !== true) {
        throw new Error(data && data.error ? data.error : "HTTP " + response.status);
      }
      return data.value;
    }

    // All colors come from DSH's own theme aliases (body[data-ds-dark-theme] swaps them),
    // so the card follows light / dark automatically and the text stays readable on both.
    var colors = {
      card: "var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-2, #ffffff))",
      line: "var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l2, rgba(127,127,127,0.28)))",
      text: "var(--dsw-alias-label-primary, #111318)",
      muted: "var(--dsw-alias-label-secondary, #61666b)",
      label: "var(--dsw-alias-label-tertiary, #7a7f86)",
      accent: "var(--dsw-alias-button-primary-fill, #111318)",
      onAccent: "var(--dsw-alias-label-primary-foreground, #ffffff)",
      danger: "var(--dsw-alias-state-error-primary, #d23f3f)",
      ok: "var(--dsw-alias-state-success-primary, #22c55e)",
      code: "var(--dsw-alias-markdown-code-block, rgba(127,127,127,0.12))"
    };

    var styles = {
      wrap: { display: "flex", flexDirection: "column", gap: "14px", color: colors.text, fontSize: "13px", lineHeight: "1.55" },
      card: { border: "0.5px solid " + colors.line, borderRadius: "12px", padding: "14px 16px", background: colors.card },
      row: { display: "flex", alignItems: "center", gap: "10px" },
      label: { fontSize: "12px", letterSpacing: "0.04em", color: colors.label, textTransform: "uppercase" },
      value: { fontFamily: "Consolas, ui-monospace, monospace", fontSize: "12px", wordBreak: "break-all" },
      button: { border: "0.5px solid " + colors.line, background: "transparent", color: colors.text, borderRadius: "7px", padding: "7px 13px", cursor: "pointer", fontSize: "13px" },
      primary: { border: "1px solid " + colors.accent, background: colors.accent, color: colors.onAccent, borderRadius: "7px", padding: "7px 13px", cursor: "pointer", fontSize: "13px", fontWeight: 600 },
      danger: { border: "0.5px solid " + colors.danger, background: "transparent", color: colors.danger, borderRadius: "7px", padding: "7px 13px", cursor: "pointer", fontSize: "13px" },
      hint: { fontSize: "12px", color: colors.muted },
      code: { fontFamily: "Consolas, ui-monospace, monospace", fontSize: "11.5px", background: colors.code, padding: "1px 5px", borderRadius: "4px" },
      dot: { width: "8px", height: "8px", borderRadius: "50%", display: "inline-block" }
    };

    function StatusDot(props) {
      var color = props.on ? colors.ok : colors.muted;
      return h("span", { style: Object.assign({}, styles.dot, { background: color }) });
    }

    function Line(props) {
      return h("div", { style: { display: "flex", gap: "10px", alignItems: "baseline", marginTop: "4px" } },
        h("span", { style: { minWidth: "92px", color: colors.muted, fontSize: "12px" } }, props.name),
        h("span", { style: styles.value }, props.children || "--"));
    }

    function Check(props) {
      return h("label", { style: { display: "flex", gap: "8px", alignItems: "flex-start", cursor: "pointer", fontSize: "12.5px" } },
        h("input", { type: "checkbox", checked: props.checked, disabled: props.disabled, onChange: function (event) { props.onChange(event.target.checked); }, style: { marginTop: "3px" } }),
        h("span", null, props.children));
    }

    function GnBootSection() {
      var [status, setStatus] = react.useState(null);
      var [busy, setBusy] = react.useState("");
      var [error, setError] = react.useState("");
      var [notice, setNotice] = react.useState("");
      var [confirming, setConfirming] = react.useState(false);
      var [takeover, setTakeover] = react.useState(true);
      var [desktop, setDesktop] = react.useState(true);
      var busyRef = react.useRef(false);
      busyRef.current = Boolean(busy);

      var refresh = react.useCallback(async function () {
        try {
          var value = await request("status");
          setStatus(value);
        } catch (err) {
          setError(err && err.message ? err.message : String(err));
        }
      }, []);

      react.useEffect(function () {
        refresh();
        var timer = setInterval(function () {
          if (!busyRef.current) refresh();
        }, 8000);
        return function () { clearInterval(timer); };
      }, [refresh]);

      var act = react.useCallback(async function (route, body, message) {
        setBusy(route);
        setError("");
        setNotice("");
        try {
          var value = await request(route, { method: "POST", body: JSON.stringify(body || {}) });
          if (value && value.status) setStatus(value.status);
          setNotice(message || "完成");
        } catch (err) {
          setError(err && err.message ? err.message : String(err));
        } finally {
          setBusy("");
        }
      }, []);

      if (!status) {
        return h("div", { style: styles.card }, h("div", { style: styles.hint }, "正在读取启动动画状态… / Loading…"));
      }

      var installed = Boolean(status.installed);
      var shortcuts = status.shortcuts;
      var bound = shortcuts && typeof shortcuts.boundCount === "number" ? shortcuts.boundCount : 0;
      var shell = status.shell || {};
      var enabled = bound > 0;

      return h("div", { className: "dsh-gn-boot-section", style: styles.wrap },
        h("style", null, SECTION_CSS),
        h("div", { style: styles.card },
          h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" } },
            h("div", null,
              h("div", { style: { fontSize: "15px", fontWeight: 700, letterSpacing: "0.02em" } }, "GN-0000 启动动画"),
              h("div", { style: styles.hint }, "白底机甲启动序列 · 在 DeepSeek Harness 窗口出现前播放")),
            h("div", { style: Object.assign({}, styles.row, { fontSize: "12px", color: colors.muted }) },
              h(StatusDot, { on: installed && enabled }),
              h("span", null, installed ? (enabled ? "已启用" : "已安装，未启用") : "未安装"))),
          h("div", { style: { marginTop: "12px", display: "flex", flexDirection: "column", gap: "2px" } },
            h(Line, { name: "DSH" }, status.appPath || "未找到 DeepSeek Harness.exe"),
            h(Line, { name: "安装目录" }, status.kitDir || "--"),
            h(Line, { name: "运行时" }, shell.exists ? ("就绪 · " + (shell.mode === "link" ? "硬链接复用 DSH 运行时" : shell.mode === "copy" ? "独立副本" : "混合模式") + (shell.builtAt ? " · " + shell.builtAt.replace("T", " ").slice(0, 19) : "")) : "未构建"),
            h(Line, { name: "快捷方式" }, shortcuts && shortcuts.ok === false ? ("读取失败：" + shortcuts.error) : (bound > 0 ? ("已接管 " + bound + " 个入口") : "未接管")),
            status.kitBytes ? h(Line, { name: "占用磁盘" }, (status.kitBytes / 1048576).toFixed(1) + " MB（含硬链接，硬链接不额外占用）") : null),
          shell.stale ? h("div", { style: { marginTop: "10px", padding: "8px 10px", borderRadius: "7px", background: "color-mix(in srgb, " + colors.danger + " 12%, transparent)", color: colors.danger, fontSize: "12px" } },
            "检测到 DSH 运行时已更新，动画壳可能需要重建。插件会在后台自动重建，也可手动点击「重建运行时」。") : null,
          !status.appPath ? h("div", { style: { marginTop: "10px", color: colors.danger, fontSize: "12px" } },
            "没有找到 DeepSeek Harness.exe。请通过 DSH 桌面端运行插件，或设置环境变量 DSH_GN_APP 指向 exe。") : null),

        h("div", { style: styles.card },
          h("div", { style: styles.label }, "启用方式"),
          h("div", { style: { marginTop: "8px", display: "flex", flexDirection: "column", gap: "8px" } },
            h(Check, { checked: takeover, onChange: setTakeover, disabled: Boolean(busy) },
              "接管桌面 / 开始菜单里现有的 DeepSeek Harness 快捷方式（先备份，随时可一键还原）"),
            h(Check, { checked: desktop, onChange: setDesktop, disabled: Boolean(busy) },
              "同时在桌面创建独立入口 DeepSeek Harness (GN-0000)")),
          h("div", { style: { marginTop: "10px", display: "flex", flexWrap: "wrap", gap: "8px" } },
            h("button", { style: styles.primary, disabled: Boolean(busy),
              onClick: function () { act("enable", { takeover: takeover, desktop: desktop }, "启动动画已启用"); } },
              busy === "enable" ? "正在启用…" : (installed ? "应用启用设置" : "安装并启用")),
            h("button", { style: styles.button, disabled: Boolean(busy), onClick: function () { act("preview", {}, "预览已开始，动画会自动淡出"); } },
              "预览动画"),
            h("button", { style: styles.button, disabled: Boolean(busy) || !installed, onClick: function () { act("rebuild", {}, "运行时已重建"); } },
              busy === "rebuild" ? "正在重建…" : "重建运行时")),
          h("div", { style: Object.assign({}, styles.hint, { marginTop: "10px" }) },
            "安装只写入插件自己的目录；动画运行时通过硬链接复用 DSH 自带的 Electron，不重复占用约 370MB。卸载会还原所有已接管的快捷方式。")),

        h("div", { style: styles.card },
          h("div", { style: styles.label }, "维护"),
          h("div", { style: { marginTop: "8px", display: "flex", flexWrap: "wrap", gap: "8px" } },
            h("button", { style: styles.button, disabled: Boolean(busy) || !installed, onClick: function () { act("disable", {}, "已还原快捷方式，动画不再播放"); } },
              busy === "disable" ? "正在还原…" : "还原快捷方式 / 停用"),
            h("button", { style: styles.button, disabled: Boolean(busy) || !installed, onClick: function () { act("open-folder", {}, "已打开安装目录"); } },
              "打开安装目录"),
            h("span", { style: { display: "inline-flex", gap: "8px", alignItems: "center" } },
              confirming
                ? h("span", { style: { display: "inline-flex", gap: "8px", alignItems: "center" } },
                    h("span", { style: styles.hint }, "确认删除动画套件并还原快捷方式？"),
                    h("button", { style: styles.danger, disabled: Boolean(busy), onClick: function () {
                      setConfirming(false);
                      act("uninstall", {}, "已卸载并还原快捷方式");
                    } }, busy === "uninstall" ? "正在卸载…" : "确认卸载"),
                    h("button", { style: styles.button, disabled: Boolean(busy), onClick: function () { setConfirming(false); } }, "取消"))
                : h("button", { style: styles.danger, disabled: Boolean(busy) || !installed, onClick: function () { setConfirming(true); } }, "卸载"))),
          h("div", { style: Object.assign({}, styles.hint, { marginTop: "10px" }) },
            "提示：DSH 升级后如果动画壳失效，可在本页点「重建运行时」，或等待下次 DSH 启动后自动重建。")),

        error ? h("div", { style: { padding: "9px 12px", borderRadius: "7px", background: "color-mix(in srgb, " + colors.danger + " 12%, transparent)", color: colors.danger, fontSize: "12.5px" } }, error) : null,
        notice ? h("div", { style: { padding: "9px 12px", borderRadius: "7px", background: "color-mix(in srgb, " + colors.ok + " 12%, transparent)", color: colors.ok, fontSize: "12.5px" } }, notice) : null);
    }

    // Keep native controls (checkboxes) on the same light/dark side as the card.
    var SECTION_CSS = "body[data-ds-dark-theme] .dsh-gn-boot-section{color-scheme:dark}" +
      "body:not([data-ds-dark-theme]) .dsh-gn-boot-section{color-scheme:light}";

    var inject = ["slots"];

    function apply(ctx) {
      ctx.slots.inject("settings.section", function () {
        return ctx.slots.register({
          name: "settings.section",
          id: "gn-boot",
          order: 120,
          label: function () { return "启动动画"; }
        }, GnBootSection);
      });
    }

    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  }
});
