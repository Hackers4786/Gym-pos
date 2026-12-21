const fs = require("node:fs");
const path = require("node:path");

const clientPath = path.join(
  __dirname,
  "..",
  "node_modules",
  "whatsapp-web.js",
  "src",
  "Client.js",
);

if (!fs.existsSync(clientPath)) {
  throw new Error("whatsapp-web.js is missing; install project dependencies first.");
}

let source = fs.readFileSync(clientPath, "utf8").replace(/\r\n/g, "\n");
const oldQrBlock = `                        const onRefChange = (_, ref) => {
                            if (ref == null) return;
                            window.onQRChangedEvent(getQR(ref));
                        };

                        window.onQRChangedEvent(
                            getQR(window.require('WAWebConnModel').Conn.ref),
                        ); // initial qr
                        window
                            .require('WAWebConnModel')
                            .Conn.on('change:ref', onRefChange); // future QR changes

                        // Remove QR listener once authentication succeeds
                        window
                            .require('WAWebBackendEventBus')
                            .BackendEventBus.on('open_socket_stream', () => {
                                window
                                    .require('WAWebConnModel')
                                    .Conn.off('change:ref', onRefChange);
                            });`;
const newQrBlock = `                        let lastCode = null;
                        let paintedSeen = false;
                        const emitCode = (code) => {
                            if (!code || code === lastCode) return;
                            lastCode = code;
                            window.onQRChangedEvent(code);
                        };
                        const emitPaintedQR = () => {
                            const holder = document.querySelector('[data-ref]');
                            const code = holder && holder.getAttribute('data-ref');
                            if (!code || !holder.querySelector('canvas')) return false;
                            paintedSeen = true;
                            emitCode(code);
                            return true;
                        };
                        const onRefChange = (_, ref) => {
                            if (ref == null) return;
                            // Recent WhatsApp Web pages paint a prefixed QR into the DOM.
                            if (!emitPaintedQR() && !paintedSeen) emitCode(getQR(ref));
                        };
                        if (!emitPaintedQR()) {
                            const ref = window.require('WAWebConnModel').Conn.ref;
                            if (ref) emitCode(getQR(ref));
                        }
                        const conn = window.require('WAWebConnModel').Conn;
                        conn.on('change:ref', onRefChange);
                        const qrObserver = new MutationObserver(() => {
                            emitPaintedQR();
                        });
                        qrObserver.observe(document.body, {
                            subtree: true,
                            childList: true,
                            attributes: true,
                            attributeFilter: ['data-ref'],
                        });
                        window.require('WAWebBackendEventBus').BackendEventBus.on(
                            'open_socket_stream',
                            () => {
                                qrObserver.disconnect();
                                conn.off('change:ref', onRefChange);
                            },
                        );`;

if (!source.includes("const emitPaintedQR = () =>")) {
  if (!source.includes(oldQrBlock)) {
    throw new Error("Unexpected whatsapp-web.js QR code; the compatibility patch was not applied.");
  }
  source = source.replace(oldQrBlock, newQrBlock);
}

const oldRefresh = `                        await this.pupPage.evaluate(() => {
                            window.require('WAWebCmd').Cmd.refreshQR();
                        });`;
const newRefresh = `                        await this.pupPage
                            .evaluate(() => {
                                const bus = window.require?.('WAWebBackendEventBus')?.BackendEventBus;
                                if (bus && typeof bus.triggerRefreshQR === 'function') {
                                    return bus.triggerRefreshQR();
                                }
                                return window.require?.('WAWebCmd')?.Cmd?.refreshQR();
                            })
                            .catch(() => {});`;

if (!source.includes("triggerRefreshQR")) {
  if (!source.includes(oldRefresh)) {
    throw new Error("Unexpected WhatsApp QR refresh code; the compatibility patch was not applied.");
  }
  source = source.replace(oldRefresh, newRefresh);
}

const oldNavigationBlock = `            const storeAvailable = await this.pupPage.evaluate(() => {
                return typeof window.WWebJS !== 'undefined';
            });

            if (!isLogout && storeAvailable) return;

            await this.inject();`;
const newNavigationBlock = `            // Navigation may replace the execution context while injection starts.
            let storeAvailable;
            try {
                storeAvailable = await this.pupPage.evaluate(() => {
                    return typeof window.WWebJS !== 'undefined';
                });
            } catch (error) {
                if (/execution context was destroyed|most likely because of a navigation|attempted to use detached frame/i.test(String(error))) return;
                throw error;
            }

            if (!isLogout && storeAvailable) return;

            try {
                await this.inject();
            } catch (error) {
                if (!/execution context was destroyed|most likely because of a navigation|attempted to use detached frame/i.test(String(error))) throw error;
            }`;

if (!source.includes("Navigation may replace the execution context while injection starts.")) {
  if (!source.includes(oldNavigationBlock)) {
    throw new Error("Unexpected WhatsApp navigation handler; the compatibility patch was not applied.");
  }
  source = source.replace(oldNavigationBlock, newNavigationBlock);
}
source = source.replaceAll(
  "execution context was destroyed|most likely because of a navigation/i",
  "execution context was destroyed|most likely because of a navigation|attempted to use detached frame/i",
);

const oldInitialInject = `        await this.inject();
    }

    _registerFramenavigatedHandler() {`;
const newInitialInject = `        let lastInjectionError = null;
        for (let attempt = 0; attempt < 8; attempt++) {
            try {
                await this.inject();
                lastInjectionError = null;
                break;
            } catch (error) {
                lastInjectionError = error;
                if (!/execution context was destroyed|most likely because of a navigation|attempted to use detached frame/i.test(String(error))) throw error;
                if (attempt < 7) await new Promise((resolve) => setTimeout(resolve, 750));
            }
        }
        if (lastInjectionError) throw lastInjectionError;
    }

    _registerFramenavigatedHandler() {`;

if (!source.includes("let lastInjectionError = null;")) {
  if (!source.includes(oldInitialInject)) {
    throw new Error("Unexpected WhatsApp client initialization; the navigation retry patch was not applied.");
  }
  source = source.replace(oldInitialInject, newInitialInject);
}

fs.writeFileSync(clientPath, source);
console.log("Applied WhatsApp Web QR compatibility patch.");
