(() => {
  "use strict";

  const isBrowser = typeof window !== "undefined";
  const OWOPUnlocked = typeof OWOP !== "undefined" && typeof OWOP.require !== "undefined";

  let WebSocketImpl;
  let EventEmitter;
  let nodeCanvas = null;

  if (isBrowser) {
    WebSocketImpl = window.WebSocket;
    if (OWOPUnlocked) EventEmitter = OWOP.require("events");
  } else {
    WebSocketImpl = require("ws");
    EventEmitter = require("events");
  }

  if (!EventEmitter) {
    EventEmitter = class EventEmitter {
      constructor() {
        this._events = new Map();
      }
      on(name, listener) {
        let list = this._events.get(name);
        if (!list) this._events.set(name, list = []);
        list.push(listener);
        return this;
      }
      once(name, listener) {
        const wrapper = (...args) => {
          this.off(name, wrapper);
          listener.apply(this, args);
        };
        wrapper.listener = listener;
        return this.on(name, wrapper);
      }
      off(name, listener) {
        const list = this._events.get(name);
        if (!list) return this;
        const i = list.findIndex(l => l === listener || l.listener === listener);
        if (i !== -1) list.splice(i, 1);
        return this;
      }
      removeAllListeners(name) {
        if (name === undefined) this._events.clear();
        else this._events.delete(name);
        return this;
      }
      emit(name, ...args) {
        const list = this._events.get(name);
        if (!list || !list.length) return false;
        for (const listener of list.slice()) listener.apply(this, args);
        return true;
      }
    };
    EventEmitter.prototype.addListener = EventEmitter.prototype.on;
    EventEmitter.prototype.removeListener = EventEmitter.prototype.off;
  }

  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

  class Bucket {
    constructor(rate, time, infinite = false) {
      this.lastCheck = Date.now();
      this.allowance = rate;
      this.rate = rate;
      this.time = time;
      this.infinite = infinite || time === 0;
    }
    update() {
      if (this.infinite) return;
      const now = Date.now();
      this.allowance = Math.min(this.rate, this.allowance + (now - this.lastCheck) / 1000 * (this.rate / this.time));
      this.lastCheck = now;
    }
    canSpend(count = 1) {
      if (this.infinite) return true;
      this.update();
      if (this.allowance < count) return false;
      this.allowance -= count;
      return true;
    }
    timeUntil(count = 1) {
      if (this.infinite) return 0;
      this.update();
      if (this.allowance >= count) return 0;
      if (this.rate <= 0 || count > this.rate) return Infinity;
      return Math.ceil((count - this.allowance) * this.time / this.rate * 1000);
    }
    async spend(count = 1) {
      for (;;) {
        const wait = this.timeUntil(count);
        if (wait === Infinity) return false;
        if (wait === 0 && this.canSpend(count)) return true;
        await sleep(wait);
      }
    }
  }

  class WeirdDataView {
    constructor(arrayBuffer = new ArrayBuffer(0)) {
      this.offset = 0;
      this.dv = new DataView(arrayBuffer);
    }
    get buffer() {
      return this.dv.buffer;
    }
    get byteLength() {
      return this.dv.byteLength;
    }
    setUint8(value, offset = this.offset, addToOffset = true) {
      this.dv.setUint8(offset, value);
      this.offset = addToOffset ? offset + 1 : offset;
    }
    setInt8(value, offset = this.offset, addToOffset = true) {
      this.dv.setInt8(offset, value);
      this.offset = addToOffset ? offset + 1 : offset;
    }
    setUint16(value, offset = this.offset, littleEndian = true, addToOffset = true) {
      this.dv.setUint16(offset, value, littleEndian);
      this.offset = addToOffset ? offset + 2 : offset;
    }
    setInt16(value, offset = this.offset, littleEndian = true, addToOffset = true) {
      this.dv.setInt16(offset, value, littleEndian);
      this.offset = addToOffset ? offset + 2 : offset;
    }
    setUint32(value, offset = this.offset, littleEndian = true, addToOffset = true) {
      this.dv.setUint32(offset, value, littleEndian);
      this.offset = addToOffset ? offset + 4 : offset;
    }
    setInt32(value, offset = this.offset, littleEndian = true, addToOffset = true) {
      this.dv.setInt32(offset, value, littleEndian);
      this.offset = addToOffset ? offset + 4 : offset;
    }
    getUint8(offset = this.offset, addToOffset = true) {
      const data = this.dv.getUint8(offset);
      this.offset = addToOffset ? offset + 1 : offset;
      return data;
    }
    getInt8(offset = this.offset, addToOffset = true) {
      const data = this.dv.getInt8(offset);
      this.offset = addToOffset ? offset + 1 : offset;
      return data;
    }
    getUint16(offset = this.offset, littleEndian = true, addToOffset = true) {
      const data = this.dv.getUint16(offset, littleEndian);
      this.offset = addToOffset ? offset + 2 : offset;
      return data;
    }
    getInt16(offset = this.offset, littleEndian = true, addToOffset = true) {
      const data = this.dv.getInt16(offset, littleEndian);
      this.offset = addToOffset ? offset + 2 : offset;
      return data;
    }
    getUint32(offset = this.offset, littleEndian = true, addToOffset = true) {
      const data = this.dv.getUint32(offset, littleEndian);
      this.offset = addToOffset ? offset + 4 : offset;
      return data;
    }
    getInt32(offset = this.offset, littleEndian = true, addToOffset = true) {
      const data = this.dv.getInt32(offset, littleEndian);
      this.offset = addToOffset ? offset + 4 : offset;
      return data;
    }
  }

  class ChunkSystem {
    static getIbyXY(x, y, w) {
      return (y * w + x) * 3;
    }
    constructor() {
      this.chunks = {};
      this.chunkProtected = {};
    }
    setChunk(x, y, data) {
      if (!data || typeof x !== "number" || typeof y !== "number") throw new Error("x or y is not a number or no data!");
      return this.chunks[`${x},${y}`] = data;
    }
    getChunk(x, y) {
      return this.chunks[`${x},${y}`];
    }
    removeChunk(x, y) {
      delete this.chunkProtected[`${x},${y}`];
      return delete this.chunks[`${x},${y}`];
    }
    setPixel(x, y, rgb) {
      const size = Client.options.chunkSize;
      const chunk = this.getChunk(Math.floor(x / size), Math.floor(y / size));
      if (!chunk) return false;
      const i = ChunkSystem.getIbyXY(x & size - 1, y & size - 1, size);
      chunk[i] = rgb[0];
      chunk[i + 1] = rgb[1];
      chunk[i + 2] = rgb[2];
      return true;
    }
    getPixel(x, y) {
      const size = Client.options.chunkSize;
      const chunk = this.getChunk(Math.floor(x / size), Math.floor(y / size));
      if (!chunk) return;
      const i = ChunkSystem.getIbyXY(x & size - 1, y & size - 1, size);
      return [chunk[i], chunk[i + 1], chunk[i + 2]];
    }
    setChunkProtection(x, y, newState) {
      if (newState) this.chunkProtected[`${x},${y}`] = true;
      else delete this.chunkProtected[`${x},${y}`];
      return true;
    }
    isProtected(x, y) {
      return !!this.chunkProtected[`${x},${y}`];
    }
  }

  const canvasUtils = {
    getIbyXY(x, y, w) {
      return (y * w + x) * 4;
    },
    _lerp(color1, color2, factor = 0.5) {
      return Math.round(color1 + (color2 - color1) * factor);
    },
    lerp(color1, color2, factor = 0.5) {
      const result = new Uint8ClampedArray(3);
      for (let i = 0; i < 3; i++) result[i] = canvasUtils._lerp(color1[i], color2[i], factor);
      return result;
    },
    node() {
      if (!nodeCanvas) nodeCanvas = require("canvas");
      return nodeCanvas;
    },
    createCanvas(width, height) {
      if (!isBrowser) return canvasUtils.node().createCanvas(width, height);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      return canvas;
    },
    createImageData(...args) {
      if (!isBrowser) return canvasUtils.node().createImageData(...args);
      return document.createElement("canvas").getContext("2d").createImageData(...args);
    },
    imageDataToCtx(imageData) {
      const ctx = canvasUtils.createCanvas(imageData.width, imageData.height).getContext("2d");
      ctx.putImageData(imageData, 0, 0);
      return ctx;
    },
    dataToImageData(data, width, height, hasAlpha = true, alpha = 255) {
      const imageData = canvasUtils.createImageData(width, height);
      imageData.data.set(hasAlpha ? data : canvasUtils.addAlphaToData(data, alpha));
      return imageData;
    },
    removeAlphaFromImageData(data) {
      if (data.length % 4 !== 0) throw new Error("Data is not image data");
      const newData = new Uint8ClampedArray(data.length / 4 * 3);
      for (let i = 0, j = 0; i < newData.length; j++) {
        newData[i++] = data[j++];
        newData[i++] = data[j++];
        newData[i++] = data[j++];
      }
      return newData;
    },
    addAlphaToData(data, alpha = 255) {
      if (data.length % 3 !== 0) throw new Error("Data is not RGB data");
      const newData = new Uint8ClampedArray(data.length / 3 * 4);
      for (let i = 0, j = 0; i < newData.length;) {
        newData[i++] = data[j++];
        newData[i++] = data[j++];
        newData[i++] = data[j++];
        newData[i++] = alpha;
      }
      return newData;
    }
  };

  class Client extends EventEmitter {
    static options = {
      chunkSize: 16,
      regionSize: 16,
      maxTileSize: 256,
      regionLoadBucket: [300, 5],
      maxChatBuffer: 256,
      maxMessageLength: {
        0: 128,
        1: 128,
        2: 512,
        3: 16384
      },
      maxWorldNameLength: 24,
      worldBorder: 0xFFFFF,
      misc: {
        chatVerification: String.fromCharCode(10),
        tokenVerification: "CaptchA",
        worldVerification: 25565
      },
      opcode: {
        setId: 0,
        worldUpdate: 1,
        chunkLoad: 2,
        teleport: 3,
        setRank: 4,
        captcha: 5,
        setPQuota: 6,
        chunkProtected: 7,
        maxCount: 8,
        donUntil: 9,
        chunkArea: 10,
        areaLimit: 11
      },
      chatQuota: {
        0: [4, 6],
        1: [4, 6],
        2: [4, 6],
        3: [4, 0]
      },
      captchaState: {
        WAITING: 0,
        VERIFYING: 1,
        VERIFIED: 2,
        OK: 3,
        INVALID: 4
      },
      tools: {
        0: [1, "cursor"],
        1: [0, "move"],
        2: [0, "pipette"],
        3: [2, "eraser"],
        4: [0, "zoom"],
        5: [1, "bucket"],
        6: [2, "paste"],
        7: [0, "export"],
        8: [1, "line"],
        9: [2, "protect"],
        10: [2, "copy"]
      }
    };

    static utils = {
      shouldMove(x1, y1, x2, y2) {
        const size = Client.options.chunkSize;
        const dx = Math.floor(x2 / size) - Math.floor(x1 / size);
        const dy = Math.floor(y2 / size) - Math.floor(y1 / size);
        return dx * dx + dy * dy >= 9;
      },
      // Decodes one RLE chunk at pos into out (RGB), returns the position after it
      decodeChunk(src, pos, out) {
        const length = src[pos] | src[pos + 1] << 8;
        const runs = src[pos + 2] | src[pos + 3] << 8;
        const data = pos + 4 + runs * 2;
        let p = data;
        let u = 0;
        for (let i = 0; i < runs; i++) {
          const runAt = data + (src[pos + 4 + i * 2] | src[pos + 5 + i * 2] << 8);
          out.set(src.subarray(p, runAt), u);
          u += runAt - p;
          let count = src[runAt] | src[runAt + 1] << 8;
          const r = src[runAt + 2];
          const g = src[runAt + 3];
          const b = src[runAt + 4];
          p = runAt + 5;
          while (count--) {
            out[u++] = r;
            out[u++] = g;
            out[u++] = b;
          }
        }
        out.set(src.subarray(p, p + length - u), u);
        return p + length - u;
      },
      decompress(u8arr) {
        const out = new Uint8ClampedArray(u8arr[0] | u8arr[1] << 8);
        Client.utils.decodeChunk(u8arr, 0, out);
        return out;
      },
      Player: class {
        constructor(id) {
          this.id = id;
          this.nick = "";
          this.x = 0;
          this.y = 0;
          this.color = [0, 0, 0];
          this.tool = 0;
          this.rank = 0;
        }
      },
      createChunkFromRGB(color) {
        const tile = new Uint8ClampedArray(Client.options.chunkSize * Client.options.chunkSize * 3);
        for (let i = 0; i < tile.length;) {
          tile[i++] = color[0];
          tile[i++] = color[1];
          tile[i++] = color[2];
        }
        return tile;
      },
      isArraysSame(...arrays) {
        const first = arrays[0];
        for (let a = 1; a < arrays.length; a++) {
          const other = arrays[a];
          if (!first || !other || first.length !== other.length) return false;
          for (let i = 0; i < first.length; i++) if (first[i] !== other[i]) return false;
        }
        return true;
      }
    };

    constructor(options = {}) {
      super();
      this.clientOptions = options = Object.assign({
        ws: "wss://ourworldofpixels.com",
        world: "main",
        protocol: 1,
        autoConnectWorld: true,
        autoMakeSocket: true,
        log: true,
        reconnect: false,
        reconnectTime: 5000,
        reconnectTries: -1,
        areaRequests: true,
        captchaSiteKey: "6LcgvScUAAAAAARUXtwrM8MP0A0N70z4DHNJh-KI"
      }, options);
      if (!options.origin && !isBrowser) options.origin = options.ws.replace(/^ws/, "http");
      if (options.protocol === 0) options.areaRequests = false;

      this.reconnectTries = options.reconnectTries;
      this.destroyed = false;
      this.isWorldConnected = false;
      this.ws = null;
      this.chunkSystem = new ChunkSystem();
      this.pendingChunks = new Map();
      this.loadQueue = new Map();
      this.loadScheduled = false;
      this.loadTimer = null;
      this.regionBucket = new Bucket(...Client.options.regionLoadBucket);
      this.maxAreaChunks = 0;
      this.tileSize = Client.options.regionSize;
      this.chunksInFlight = 0;
      this.players = {};
      this.player = {
        id: null,
        color: [0, 0, 0],
        tool: 0,
        x: 0,
        y: 0,
        rank: 0,
        nick: options.nick,
        chatBucket: new Bucket(...Client.options.chatQuota[0]),
        pixelBucket: new Bucket(0, 1),
        pixelMultiplier: 1,
        donationUntil: 0
      };

      if (options.controller && !isBrowser) {
        process.openStdin().on("data", d => {
          try {
            console.log(String(eval(d.toString().trim())).slice(0, 1000));
          } catch (e) {
            console.log(`[ERROR]: ${e.name}: ${e.message}\n${e.stack}`);
          }
        });
      }

      this.chat = {
        messages: [],
        send: (message, sendModifier = true) => {
          if (!this.isOpen()) return false;
          if (!options.unsafe) {
            if (this.player.rank < 3 && !this.player.chatBucket.canSpend(1)) return false;
            message = message.slice(0, Client.options.maxMessageLength[this.player.rank]);
          }
          if (sendModifier) message = this.chat.sendModifier(message);
          this.ws.send(message + Client.options.misc.chatVerification);
          return true;
        },
        recvModifier: message => message,
        sendModifier: message => message,
        // returns [user, message, isTell, rawMessage], user.rank 4 is discord
        parseMessage: msg => {
          const parts = msg.split(": ");
          if (msg.startsWith("DEV") || msg.toLowerCase().startsWith("server:") || msg.startsWith("[Server]") ||
            msg[0] === "<" || parts.length < 2) return [null, null, null, msg];

          const before = parts.shift();
          const message = parts.join(": ").trim();
          const user = { rank: 0, id: null, nick: "" };
          let tell = false;

          if (before.startsWith("[D]")) {
            user.rank = 4;
            user.nick = before.slice(4).trim();
          } else if (before.startsWith("(M)")) {
            user.rank = 2;
            user.nick = before.slice(4).trim();
          } else if (before.startsWith("(A)")) {
            user.rank = 3;
            user.nick = before.slice(4).trim();
          } else if (before.startsWith("[")) {
            const end = before.indexOf("]");
            user.id = +before.slice(1, end);
            user.nick = before.slice(end + 1).trim();
          } else if (/^[0-9]/.test(before)) {
            user.id = +before;
            user.nick = before.trim();
          } else if (/^-> [0-9]/.test(before)) {
            tell = true;
            user.id = +before.split(" ")[1];
            user.nick = String(user.id);
          } else if (before.toLowerCase().startsWith("-> you tell")) {
            tell = true;
            user.id = this.player.id;
            user.nick = this.player.nick;
          }
          return [user, message, tell, msg];
        }
      };

      this.world = {
        name: null,
        join: (name = options.world) => {
          name = String(name).toLowerCase().replace(/[^a-z0-9._]/g, "").slice(0, Client.options.maxWorldNameLength) || "main";
          const buf = new Uint8Array(name.length + 2);
          for (let i = 0; i < name.length; i++) buf[i] = name.charCodeAt(i);
          new DataView(buf.buffer).setUint16(name.length, options.worldVerification || Client.options.misc.worldVerification, true);
          this.ws.send(buf.buffer);
          this.world.name = name;
          this.log(`Joining world: ${name}`);
        },
        leave: () => {
          if (this.ws) this.ws.close();
        },
        move: (x = this.player.x, y = this.player.y) => {
          if (!this.isOpen()) return false;
          this.player.x = +x;
          this.player.y = +y;
          this.sendPlayerUpdate();
          return true;
        },
        setPixel: (x = this.player.x, y = this.player.y, color = this.player.color, wolfMove, sneaky, move = this.player.rank < 3) => {
          if (!this.isOpen()) return false;
          x = Math.floor(x);
          y = Math.floor(y);
          if (!options.unsafe && (this.player.rank === 0 || !this.player.pixelBucket.canSpend(1))) return false;
          const oldX = this.player.x;
          const oldY = this.player.y;
          this.player.color = color;
          if (wolfMove) {
            if (Client.utils.shouldMove(this.player.x, this.player.y, x, y)) this.world.move(x, y);
          } else if (move) {
            this.world.move(x, y);
          }
          const dv = new DataView(new ArrayBuffer(11));
          dv.setInt32(0, x, true);
          dv.setInt32(4, y, true);
          dv.setUint8(8, color[0]);
          dv.setUint8(9, color[1]);
          dv.setUint8(10, color[2]);
          this.ws.send(dv.buffer);
          if (sneaky) this.world.move(oldX, oldY);
          return true;
        },
        setTool: (tool = 0) => {
          this.player.tool = +tool;
          if (!this.isOpen()) return false;
          this.sendPlayerUpdate();
          return true;
        },
        setColor: (color = [0, 0, 0]) => {
          this.player.color = color;
          if (!this.isOpen()) return false;
          this.sendPlayerUpdate();
          return true;
        },
        pasteChunk: (x, y, data) => {
          if (!this.isOpen() || !options.unsafe && this.player.rank < 2) return false;
          const buf = new Uint8Array(8 + Client.options.chunkSize * Client.options.chunkSize * 3);
          const dv = new DataView(buf.buffer);
          dv.setInt32(0, x, true);
          dv.setInt32(4, y, true);
          buf.set(data, 8);
          this.ws.send(buf.buffer);
          return true;
        },
        // image is ImageData, or a canvas/image when isImage is true, transparent pixels keep what is already there
        pasteImageData: async (x, y, image, isImage) => {
          if (!this.isOpen() || !options.unsafe && this.player.rank < 2) return false;
          x = Math.floor(x);
          y = Math.floor(y);
          const size = Client.options.chunkSize;
          const chunkX1 = Math.floor(x / size);
          const chunkY1 = Math.floor(y / size);
          const chunkX2 = Math.floor((x + image.width - 1) / size);
          const chunkY2 = Math.floor((y + image.height - 1) / size);
          const width = (chunkX2 - chunkX1 + 1) * size;
          const height = (chunkY2 - chunkY1 + 1) * size;

          await this.world.requestArea(chunkX1, chunkY1, chunkX2, chunkY2);

          const ctx = canvasUtils.createCanvas(width, height).getContext("2d");
          const background = ctx.createImageData(width, height);
          for (let cy = chunkY1; cy <= chunkY2; cy++) {
            for (let cx = chunkX1; cx <= chunkX2; cx++) {
              const chunk = this.chunkSystem.getChunk(cx, cy);
              for (let py = 0; py < size; py++) {
                let i = (((cy - chunkY1) * size + py) * width + (cx - chunkX1) * size) * 4;
                for (let j = py * size * 3, end = j + size * 3; j < end;) {
                  background.data[i++] = chunk[j++];
                  background.data[i++] = chunk[j++];
                  background.data[i++] = chunk[j++];
                  background.data[i++] = 255;
                }
              }
            }
          }
          ctx.putImageData(background, 0, 0);
          ctx.drawImage(isImage ? image : canvasUtils.imageDataToCtx(image).canvas, x - chunkX1 * size, y - chunkY1 * size);
          const result = ctx.getImageData(0, 0, width, height).data;

          for (let cy = chunkY1; cy <= chunkY2; cy++) {
            for (let cx = chunkX1; cx <= chunkX2; cx++) {
              const data = new Uint8ClampedArray(size * size * 3);
              for (let py = 0, j = 0; py < size; py++) {
                let i = (((cy - chunkY1) * size + py) * width + (cx - chunkX1) * size) * 4;
                for (let end = j + size * 3; j < end; i++) {
                  data[j++] = result[i++];
                  data[j++] = result[i++];
                  data[j++] = result[i++];
                }
              }
              if (Client.utils.isArraysSame(data, this.chunkSystem.getChunk(cx, cy))) continue;
              if (!options.unsafe && this.player.rank < 3 && !await this.player.pixelBucket.spend(1)) return false;
              if (!this.world.pasteChunk(cx, cy, data)) return false;
            }
          }
          return true;
        },
        protectChunk: (x, y, newState = 1) => {
          if (!this.isOpen() || !options.unsafe && this.player.rank < 2) return false;
          const dv = new DataView(new ArrayBuffer(10));
          dv.setInt32(0, x, true);
          dv.setInt32(4, y, true);
          dv.setUint8(8, newState ? 1 : 0);
          this.ws.send(dv.buffer);
          return true;
        },
        clearChunk: (x, y, color = this.player.color) => {
          if (!this.isOpen() || !options.unsafe && this.player.rank < 2) return false;
          if (options.protocol === 0) {
            if (color[0] === 255 && color[1] === 255 && color[2] === 255) {
              const dv = new DataView(new ArrayBuffer(9));
              dv.setInt32(0, x, true);
              dv.setInt32(4, y, true);
              this.ws.send(dv.buffer);
            } else {
              this.world.pasteChunk(x, y, Client.utils.createChunkFromRGB(color));
            }
            return true;
          }
          const dv = new DataView(new ArrayBuffer(13));
          dv.setInt32(0, x, true);
          dv.setInt32(4, y, true);
          dv.setUint8(8, color[0]);
          dv.setUint8(9, color[1]);
          dv.setUint8(10, color[2]);
          this.ws.send(dv.buffer);
          return true;
        },
        // chunk coordinates, or pixel coordinates when inaccurate is true
        requestChunk: (x, y, inaccurate) => {
          if (inaccurate) {
            x = Math.floor(x / Client.options.chunkSize);
            y = Math.floor(y / Client.options.chunkSize);
          }
          const chunk = this.chunkSystem.getChunk(x, y);
          if (chunk) return Promise.resolve(chunk);
          const key = `${x},${y}`;
          let pending = this.pendingChunks.get(key);
          if (pending) return pending.promise;
          if (!this.isWorldConnected) return Promise.reject(new Error("Not connected to a world"));
          const wb = Client.options.worldBorder;
          if (x > wb || y > wb || x < ~wb || y < ~wb) return Promise.reject(new RangeError(`Chunk ${key} is outside of the world`));
          pending = {};
          pending.promise = new Promise((resolve, reject) => {
            pending.resolve = resolve;
            pending.reject = reject;
          });
          this.pendingChunks.set(key, pending);
          const size = this.tileSize;
          const tileX = Math.floor(x / size);
          const tileY = Math.floor(y / size);
          const tileKey = `${tileX},${tileY}`;
          let tile = this.loadQueue.get(tileKey);
          if (!tile) this.loadQueue.set(tileKey, tile = { x: tileX * size, y: tileY * size, count: 0, missing: new Uint8Array(size * size) });
          tile.missing[(y - tile.y) * size + x - tile.x] = 1;
          tile.count++;
          if (!this.loadScheduled) {
            this.loadScheduled = true;
            Promise.resolve().then(() => {
              this.loadScheduled = false;
              this.pumpLoadQueue();
            });
          }
          return pending.promise;
        },
        // inclusive chunk rectangle, resolves to the chunks row by row
        requestArea: (x1, y1, x2, y2) => {
          const chunks = [];
          for (let y = Math.min(y1, y2), ey = Math.max(y1, y2); y <= ey; y++) {
            for (let x = Math.min(x1, x2), ex = Math.max(x1, x2); x <= ex; x++) {
              chunks.push(this.world.requestChunk(x, y));
            }
          }
          return Promise.all(chunks);
        },
        getPixel: async (x = this.player.x, y = this.player.y) => {
          if (isBrowser && options.simpleChunks) return OWOP.world.getPixel(x, y);
          await this.world.requestChunk(x, y, true);
          return this.chunkSystem.getPixel(x, y);
        }
      };

      this.captcha = {
        usedKeys: [],
        login: key => {
          if (!this.isOpen() || this.captcha.usedKeys.includes(key)) return false;
          if (!key.startsWith("LETMEINPLZ")) this.captcha.usedKeys.push(key);
          this.ws.send(Client.options.misc.tokenVerification + key);
          return true;
        },
        renderCaptcha: (uniqueName = true) => {
          if (!isBrowser) throw new Error("Node JS can't use renderCaptcha");
          return new Promise(resolve => {
            OWOP.windowSys.addWindow(new OWOP.windowSys.class.window("Verification Needed" + (uniqueName ? String.fromCharCode(Math.random() * 100) : ""), {
              closeable: true,
              moveable: true
            }, win => {
              grecaptcha.render(win.addObj(OWOP.util.mkHTML("div", {})), {
                theme: "dark",
                sitekey: options.captchaSiteKey,
                callback: token => {
                  win.close();
                  resolve(token);
                }
              });
            }));
          });
        },
        renderAndLogin: async (unique = true) => this.captcha.login(await this.captcha.renderCaptcha(unique))
      };

      if (options.autoMakeSocket) this.makeSocket();
    }

    log(...args) {
      if (this.clientOptions.log) console.log(...args);
    }

    isOpen() {
      return !!this.ws && this.ws.readyState === 1;
    }

    sendPlayerUpdate() {
      const dv = new DataView(new ArrayBuffer(12));
      dv.setInt32(0, this.player.x * 16, true);
      dv.setInt32(4, this.player.y * 16, true);
      dv.setUint8(8, this.player.color[0]);
      dv.setUint8(9, this.player.color[1]);
      dv.setUint8(10, this.player.color[2]);
      dv.setUint8(11, this.player.tool);
      this.ws.send(dv.buffer);
    }

    // sends queued tiles without going over the server region load limit (kicks above 350 per 5 seconds) or its send buffer
    pumpLoadQueue() {
      if (this.loadTimer !== null || !this.isOpen()) return;
      const maxInFlight = Math.max(this.maxAreaChunks, Client.options.regionSize * Client.options.regionSize);
      const regions = (this.tileSize / Client.options.regionSize) ** 2;
      for (const [key, tile] of this.loadQueue) {
        if (this.chunksInFlight > 0 && this.chunksInFlight + tile.count > maxInFlight) return;
        const bucket = this.regionBucket;
        if (this.player.rank < 3 && !bucket.canSpend(regions)) {
          this.loadTimer = setTimeout(() => {
            this.loadTimer = null;
            this.pumpLoadQueue();
          }, bucket.timeUntil(regions));
          return;
        }
        this.loadQueue.delete(key);
        this.sendTile(tile);
      }
    }

    // a few areas covering the missing chunks, or one 8 byte request per chunk without area support
    sendTile(tile) {
      const size = this.tileSize;
      const max = this.clientOptions.areaRequests ? this.maxAreaChunks : 0;
      const missing = tile.missing;
      this.chunksInFlight += tile.count;
      for (let i = 0; i < missing.length; i++) {
        if (!missing[i]) continue;
        const left = i % size;
        const top = Math.floor(i / size);
        if (max === 0) {
          missing[i] = 0;
          const dv = new DataView(new ArrayBuffer(8));
          dv.setInt32(0, tile.x + left, true);
          dv.setInt32(4, tile.y + top, true);
          this.ws.send(dv.buffer);
          continue;
        }
        let w = 1;
        while (left + w < size && w < max && missing[i + w]) w++;
        let h = 1;
        grow: while (top + h < size && (h + 1) * w <= max) {
          for (let j = 0; j < w; j++) if (!missing[i + h * size + j]) break grow;
          h++;
        }
        for (let row = 0; row < h; row++) missing.fill(0, i + row * size, i + row * size + w);
        const dv = new DataView(new ArrayBuffer(16));
        dv.setInt32(0, tile.x + left, true);
        dv.setInt32(4, tile.y + top, true);
        dv.setInt32(8, tile.x + left + w - 1, true);
        dv.setInt32(12, tile.y + top + h - 1, true);
        this.ws.send(dv.buffer);
      }
    }

    receiveChunk(x, y, data, locked) {
      const isNew = !this.chunkSystem.getChunk(x, y);
      this.chunkSystem.setChunk(x, y, data);
      this.chunkSystem.setChunkProtection(x, y, locked);
      const key = `${x},${y}`;
      const pending = this.pendingChunks.get(key);
      if (pending) {
        this.pendingChunks.delete(key);
        this.chunksInFlight--;
        pending.resolve(data);
      }
      this.emit("chunk", x, y, data, locked, isNew);
    }

    resetWorldState() {
      this.isWorldConnected = false;
      this.players = {};
      this.chunkSystem = new ChunkSystem();
      this.loadQueue.clear();
      clearTimeout(this.loadTimer);
      this.loadTimer = null;
      this.chunksInFlight = 0;
      this.maxAreaChunks = 0;
      this.tileSize = Client.options.regionSize;
      const pending = this.pendingChunks;
      this.pendingChunks = new Map();
      for (const request of pending.values()) request.reject(new Error("Disconnected"));
    }

    destroy() {
      this.destroyed = true;
      if (this.ws && this.ws.readyState <= 1) {
        if (this.ws.terminate) this.ws.terminate();
        else this.ws.close();
      }
      this.emit("destroy");
    }

    makeSocket() {
      const options = this.clientOptions;
      const ws = isBrowser ? new WebSocketImpl(options.ws) : new WebSocketImpl(options.ws, {
        origin: options.origin,
        agent: options.agent,
        headers: options.headers
      });
      ws.binaryType = "arraybuffer";
      this.resetWorldState();

      ws.onopen = event => {
        this.emit("open", event);
        this.log("Connected");
      };
      ws.onclose = event => {
        this.resetWorldState();
        this.emit("close", event);
        this.log("Disconnected");
        if (!this.destroyed && options.reconnect && this.reconnectTries !== 0) {
          if (this.reconnectTries > 0) this.reconnectTries--;
          setTimeout(() => this.makeSocket(), options.reconnectTime);
        }
      };
      ws.onerror = error => this.emit("error", error);
      ws.onmessage = event => {
        this.emit("rawMessage", event.data);
        if (typeof event.data === "string") this.handleText(event.data);
        else this.handleBinary(event.data);
      };

      this.ws = ws;
    }

    handleBinary(msg) {
      const op = Client.options.opcode;
      const dv = new WeirdDataView(msg);
      switch (dv.getUint8()) {
        case op.setId: {
          this.player.id = dv.getUint32();
          this.player.rank = 0;
          this.player.pixelBucket = new Bucket(0, 1);
          this.isWorldConnected = true;
          this.log(`Joined world '${this.world.name}' and got id '${this.player.id}'`);

          const options = this.clientOptions;
          if (options.adminlogin) this.chat.send("/adminlogin " + options.adminlogin);
          if (options.modlogin) this.chat.send("/modlogin " + options.modlogin);
          if (options.pass) this.chat.send("/pass " + options.pass);
          if (options.nick) this.chat.send("/nick " + options.nick);

          this.emit("join", this.world.name, this.player.id);
          break;
        }
        case op.worldUpdate: {
          let count = dv.getUint8();
          const updatedPlayers = {};
          const newPlayers = [];
          for (let i = 0; i < count; i++) {
            const id = dv.getUint32();
            let player = this.players[id];
            if (!player) {
              player = this.players[id] = new Client.utils.Player(id);
              newPlayers.push(id);
            }
            updatedPlayers[id] = player;
            player.x = dv.getInt32() / 16;
            player.y = dv.getInt32() / 16;
            player.color[0] = dv.getUint8();
            player.color[1] = dv.getUint8();
            player.color[2] = dv.getUint8();
            const tool = dv.getUint8();
            player.tool = Client.options.tools[tool] ? tool : 0;
            player.rank = Math.max(player.rank, Client.options.tools[player.tool][0]);
          }
          if (count) {
            this.emit("updatedPlayers", updatedPlayers);
            if (newPlayers.length) this.emit("newPlayers", newPlayers);
          }

          count = dv.getUint16();
          const updatedPixels = [];
          for (let i = 0; i < count; i++) {
            const pixel = {};
            if (this.clientOptions.protocol === 1) pixel.id = dv.getUint32();
            pixel.x = dv.getInt32();
            pixel.y = dv.getInt32();
            pixel.color = [dv.getUint8(), dv.getUint8(), dv.getUint8()];
            this.chunkSystem.setPixel(pixel.x, pixel.y, pixel.color);
            updatedPixels.push(pixel);
          }
          if (count) this.emit("updatedPixels", updatedPixels);

          count = dv.getUint8();
          const disconnectedPlayers = [];
          for (let i = 0; i < count; i++) {
            const id = dv.getUint32();
            disconnectedPlayers.push(id);
            delete this.players[id];
          }
          if (count) this.emit("playersLeft", disconnectedPlayers);
          break;
        }
        case op.chunkLoad: {
          const x = dv.getInt32();
          const y = dv.getInt32();
          const locked = !!dv.getUint8();
          const data = new Uint8ClampedArray(Client.options.chunkSize * Client.options.chunkSize * 3);
          Client.utils.decodeChunk(new Uint8Array(msg), 10, data);
          this.receiveChunk(x, y, data, locked);
          this.pumpLoadQueue();
          break;
        }
        case op.chunkArea: {
          const areaX = dv.getInt32();
          const areaY = dv.getInt32();
          const endX = areaX + dv.getUint16();
          const endY = areaY + dv.getUint16();
          const bytes = new Uint8Array(msg);
          let pos = 13;
          for (let y = areaY; y < endY; y++) {
            for (let x = areaX; x < endX; x++) {
              const locked = !!bytes[pos];
              const data = new Uint8ClampedArray(Client.options.chunkSize * Client.options.chunkSize * 3);
              pos = Client.utils.decodeChunk(bytes, pos + 1, data);
              this.receiveChunk(x, y, data, locked);
            }
          }
          this.pumpLoadQueue();
          break;
        }
        case op.areaLimit: {
          this.maxAreaChunks = dv.getUint32();
          const size = Client.options.regionSize;
          const tile = Math.floor(Math.sqrt(this.maxAreaChunks) / size) * size;
          this.tileSize = Math.max(size, Math.min(Client.options.maxTileSize, tile));
          break;
        }
        case op.teleport: {
          const x = dv.getInt32();
          const y = dv.getInt32();
          if (this.clientOptions.teleport) this.world.move(x, y);
          this.emit("teleport", x, y);
          break;
        }
        case op.setRank: {
          const rank = dv.getUint8();
          this.player.rank = rank;
          this.player.chatBucket = new Bucket(...Client.options.chatQuota[rank]);
          this.emit("rank", rank);
          break;
        }
        case op.captcha: {
          const state = dv.getUint8();
          this.emit("captcha", state);
          const states = Client.options.captchaState;
          this.log(`Captcha state: ${state} (${Object.keys(states).find(k => states[k] === state)})`);
          if (state === states.WAITING) {
            if (this.clientOptions.captchaPass) {
              this.log("Trying to login using captcha pass");
              this.captcha.login("LETMEINPLZ" + this.clientOptions.captchaPass);
            } else if (this.clientOptions.captchaToken) {
              this.log("Trying to login using captcha token");
              if (!this.captcha.login(this.clientOptions.captchaToken)) this.log("Login failed, token already used");
            }
          } else if (state === states.OK && this.clientOptions.autoConnectWorld) {
            this.world.join(this.clientOptions.world);
          }
          break;
        }
        case op.setPQuota: {
          const rate = dv.getUint16();
          const per = dv.getUint16();
          const multiplier = dv.byteLength >= 6 ? dv.getUint8() / 10 : 1;
          const old = this.player.pixelBucket;
          old.update();
          const bucket = new Bucket(rate, per);
          bucket.allowance = Math.min(old.allowance, rate);
          this.player.pixelBucket = bucket;
          this.player.pixelMultiplier = multiplier;
          this.emit("pquota", rate, per, multiplier);
          this.log(`New pixelQuota: ${rate}x${per}`);
          break;
        }
        case op.chunkProtected: {
          const x = dv.getInt32();
          const y = dv.getInt32();
          const locked = !!dv.getUint8();
          this.chunkSystem.setChunkProtection(x, y, locked);
          this.emit("chunkProtect", x, y, locked);
          break;
        }
        case op.maxCount: {
          this.emit("maxCount", dv.getUint16());
          break;
        }
        case op.donUntil: {
          const low = dv.getUint32();
          this.player.donationUntil = dv.getUint32() * 0x100000000 + low;
          this.emit("donation", this.player.donationUntil);
          break;
        }
      }
    }

    handleText(msg) {
      if (msg.toLowerCase().startsWith("you are banned")) {
        this.destroy();
        this.emit("ban", msg);
      }
      const parsedMessage = this.chat.parseMessage(msg);
      const user = parsedMessage[0];
      if (user && user.id && this.players[user.id]) this.players[user.id].nick = user.nick;

      msg = this.chat.recvModifier(msg);
      if (this.chat.messages.length >= Client.options.maxChatBuffer) this.chat.messages.shift();
      this.chat.messages.push(msg);

      const nick = /^\[Server\]: Nickname set to '(.*)'\.$/.exec(msg);
      if (nick) this.player.nick = nick[1];
      else if (msg === "[Server]: Nickname cleared.") this.player.nick = "";

      this.emit("message", msg, parsedMessage);
      this.log(msg);
    }
  }

  const exported = { Client, ChunkSystem, WeirdDataView, EventEmitter, Bucket, canvasUtils };
  if (isBrowser) return Object.assign({ install() {}, uninstall() { alert("Refresh page to uninstall."); } }, exported);
  module.exports = exported;
})();
