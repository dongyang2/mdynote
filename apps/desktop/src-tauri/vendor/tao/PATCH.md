# Vendored tao 0.37.3

Source: crates.io `tao 0.37.3` (Tauri 2.12.7 dependency).

This copy carries the Windows drag fix from upstream PR
[tauri-apps/tao#1472](https://github.com/tauri-apps/tao/pull/1472), which fixes
[tauri-apps/tao#1470](https://github.com/tauri-apps/tao/issues/1470):

- `src/platform_impl/windows/window.rs`: pack cursor coordinates correctly for
  `WM_NCLBUTTONDOWN`; clear the `dragging` guard if posting the message fails.
- `src/platform_impl/windows/event_loop.rs`: always clear `dragging` after
  `DefWindowProcW` returns, so a quick click whose mouse-up arrives before
  `drag_window()` does not leave every later drag permanently ignored.

The root `Cargo.toml` wires this copy in through:

```toml
[patch.crates-io]
tao = { path = "vendor/tao" }
```

Remove this vendor directory and patch entry once the locked Tao version includes
the upstream fix.
