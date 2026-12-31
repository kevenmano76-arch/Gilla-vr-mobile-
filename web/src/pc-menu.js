import { nextNavigationElement } from './controls.js';

const COLORS = ['#8b5cf6', '#22c55e', '#ef4444', '#3b82f6', '#f59e0b', '#ec4899', '#14b8a6', '#f8fafc'];
const KEY_ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'BACK', 'ENTER'],
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', '←', '→'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', '↑', '↓', 'ENTER'],
  ['Z', 'X', 'C', 'V', 'B', 'N', 'M', 'BACK', 'ENTER'],
];

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function valueOf(id, fallback = '') {
  return document.getElementById(id)?.value ?? fallback;
}

export class PCMenu {
  constructor({ network, settings, callbacks = {} }) {
    this.network = network;
    this.settings = settings;
    this.callbacks = callbacks;
    this.element = document.getElementById('pc-menu');
    this.content = document.getElementById('pc-tab-content');
    this.title = document.getElementById('pc-title');
    this.keyboard = document.getElementById('virtual-keyboard');
    this.activeTab = 'enter';
    this.pendingColor = settings.color;
    this.keyboardTarget = null;
    this.openState = false;
    this.bind();
    this.renderKeyboard();
  }

  get isOpen() { return this.openState; }

  bind() {
    this.element.addEventListener('click', (event) => this.handleClick(event));
    this.element.addEventListener('focusin', (event) => {
      if (event.target.matches('input, select')) this.keyboardTarget = event.target;
    });
    this.element.addEventListener('input', (event) => {
      if (event.target.id === 'pc-color') {
        this.pendingColor = event.target.value;
        this.updateColorSelection();
      }
    });
  }

  open() {
    this.openState = true;
    this.element.classList.remove('hidden');
    this.activeTab = 'enter';
    this.pendingColor = this.settings.color;
    this.render();
    this.refreshServers();
    this.focusFirstTab();
    this.callbacks.onOpen?.();
  }

  close() {
    if (!this.openState) return;
    this.openState = false;
    this.element.classList.add('hidden');
    this.callbacks.onClose?.();
  }

  focusFirstTab() {
    this.element.querySelector('.pc-tab')?.focus();
  }

  render() {
    this.title.textContent = this.activeTab === 'enter' ? 'Enter Server' : this.activeTab === 'color' ? 'Color' : 'Config';
    this.element.querySelectorAll('.pc-tab').forEach((tab) => tab.classList.toggle('active', tab.dataset.tab === this.activeTab));
    if (this.activeTab === 'enter') this.renderEnterServer();
    if (this.activeTab === 'color') this.renderColor();
    if (this.activeTab === 'config') this.renderConfig();
  }

  renderEnterServer() {
    this.content.innerHTML = `
      <div class="pc-form">
        <label>Endereço do servidor <input id="pc-server-url" data-nav inputmode="url" value="${escapeHtml(this.settings.serverUrl)}" placeholder="https://servidor.exemplo" /></label>
        <label>Seu nome <input id="pc-player-name" data-nav maxlength="32" value="${escapeHtml(this.settings.playerName)}" /></label>
      </div>
      <h3 class="pc-section-title">Criar servidor</h3>
      <div class="pc-form">
        <label>Nome <input id="pc-server-name" data-nav maxlength="40" placeholder="Minha sala" /></label>
        <label>Máximo de jogadores <input id="pc-max" data-nav type="number" min="1" max="10" value="10" /></label>
        <label>Visibilidade <select id="pc-visibility" data-nav><option value="public">Público</option><option value="private">Privado</option></select></label>
        <label>Senha (obrigatória no privado) <input id="pc-password" data-nav type="password" autocomplete="new-password" /></label>
        <div class="wide"><button class="action" data-action="create" type="button">Criar servidor · Enter</button></div>
      </div>
      <h3 class="pc-section-title">Entrar por código</h3>
      <div class="pc-form">
        <label>Código de 6 caracteres <input id="pc-code" data-nav maxlength="6" autocapitalize="characters" placeholder="ABC234" /></label>
        <label>Senha do privado <input id="pc-join-password" data-nav type="password" autocomplete="current-password" /></label>
        <div class="wide"><button class="action" data-action="join" type="button">Entrar na sala · Enter</button></div>
      </div>
      <h3 class="pc-section-title">Servidores públicos</h3>
      <div id="pc-server-list" class="server-list"><span>Carregando lista…</span></div>
      <button class="action" data-action="refresh" type="button" style="margin-top:10px">Atualizar lista</button>
    `;
  }

  renderColor() {
    this.content.innerHTML = `
      <p>Escolha uma cor e pressione <b>Enter</b> para aplicar no seu personagem.</p>
      <div class="color-swatches">
        ${COLORS.map((color) => `<button type="button" class="color-swatch ${color === this.pendingColor ? 'selected' : ''}" data-color="${color}" style="background:${color}" aria-label="Cor ${color}"></button>`).join('')}
      </div>
      <label class="pc-field">Cor personalizada <input id="pc-color" data-nav type="color" value="${escapeHtml(this.pendingColor)}" /></label>
      <p><span id="pc-color-preview" class="color-preview" style="background:${escapeHtml(this.pendingColor)}"></span> <b id="pc-color-name">${escapeHtml(this.pendingColor)}</b></p>
      <button class="action" data-action="apply-color" type="button">Aplicar cor · Enter</button>
    `;
  }

  renderConfig() {
    const settings = this.settings;
    this.content.innerHTML = `
      <div class="pc-form">
        <label>Modo <select id="pc-mode" data-nav><option value="one" ${settings.mode === 'one' ? 'selected' : ''}>Um analógico</option><option value="two" ${settings.mode === 'two' ? 'selected' : ''}>Dois analógicos / mãos</option></select></label>
        <label>Sensibilidade <input id="pc-sensitivity" data-nav type="range" min="0.3" max="2.5" step="0.1" value="${settings.sensitivity}" /></label>
        <label>Virada <input id="pc-snap-angle" data-nav type="range" min="15" max="90" step="15" value="${settings.snapAngle}" /></label>
        <label class="check-label"><input id="pc-turn-buttons" data-nav type="checkbox" ${settings.turnButtons ? 'checked' : ''} /> Botões de virada</label>
        <label class="check-label"><input id="pc-drag-look" data-nav type="checkbox" ${settings.dragLook ? 'checked' : ''} /> Olhar arrastado</label>
        <label class="check-label"><input id="pc-voice" data-nav type="checkbox" ${settings.voiceEnabled ? 'checked' : ''} /> Voz</label>
      </div>
      <div class="settings-actions" style="margin-top:16px">
        <button class="action" data-action="save-config" type="button">Salvar Config · Enter</button>
        <button class="action" data-action="layout" type="button">Editar layout</button>
      </div>
      <p class="help-text">As posições dos botões ficam salvas no aparelho.</p>
    `;
  }

  syncNetwork() {
    const url = valueOf('pc-server-url', this.settings.serverUrl);
    if (url) {
      this.settings.serverUrl = url;
      this.network.setUrl(url);
    }
  }

  async refreshServers() {
    this.syncNetwork();
    const list = document.getElementById('pc-server-list');
    if (!list) return;
    try {
      const result = await this.network.listServers();
      if (!document.getElementById('pc-server-list')) return;
      this.renderServerList(result.servers || []);
    } catch (error) {
      const current = document.getElementById('pc-server-list');
      if (current) current.innerHTML = `<span>${escapeHtml(error.message)}</span>`;
    }
  }

  renderServerList(servers) {
    const list = document.getElementById('pc-server-list');
    if (!list) return;
    if (!servers.length) {
      list.innerHTML = '<span>Nenhum servidor público disponível. Crie um ou entre por código.</span>';
      return;
    }
    list.innerHTML = servers.map((server) => `
      <div class="server-row">
        <span><b>${escapeHtml(server.name)}</b> <small>${escapeHtml(server.code)} · ${server.playerCount}/${server.maxPlayers}</small></span>
        <button type="button" data-join-code="${escapeHtml(server.code)}">Entrar</button>
      </div>
    `).join('');
  }

  updateColorSelection() {
    this.element.querySelectorAll('[data-color]').forEach((button) => button.classList.toggle('selected', button.dataset.color === this.pendingColor));
    const preview = document.getElementById('pc-color-preview');
    const name = document.getElementById('pc-color-name');
    if (preview) preview.style.background = this.pendingColor;
    if (name) name.textContent = this.pendingColor;
  }

  applyColor() {
    if (!/^#[0-9a-f]{6}$/i.test(this.pendingColor)) return;
    this.settings.color = this.pendingColor;
    this.callbacks.onColor?.(this.pendingColor);
    this.callbacks.onToast?.(`Cor ${this.pendingColor} aplicada.`);
  }

  saveConfig() {
    const next = {
      ...this.settings,
      mode: valueOf('pc-mode', this.settings.mode),
      sensitivity: Number(valueOf('pc-sensitivity', this.settings.sensitivity)),
      snapAngle: Number(valueOf('pc-snap-angle', this.settings.snapAngle)),
      turnButtons: document.getElementById('pc-turn-buttons')?.checked ?? true,
      dragLook: document.getElementById('pc-drag-look')?.checked ?? true,
      voiceEnabled: document.getElementById('pc-voice')?.checked ?? false,
      playerName: valueOf('pc-player-name', this.settings.playerName) || this.settings.playerName,
      serverUrl: valueOf('pc-server-url', this.settings.serverUrl) || this.settings.serverUrl,
    };
    this.callbacks.onSettings?.(next);
    this.callbacks.onToast?.('Configurações salvas.');
  }

  async createServer() {
    this.syncNetwork();
    const isPrivate = valueOf('pc-visibility') === 'private';
    const password = valueOf('pc-password');
    if (isPrivate && !password) throw new Error('Servidores privados exigem senha.');
    const result = await this.network.createServer({
      name: valueOf('pc-server-name'),
      maxPlayers: Number(valueOf('pc-max', '10')),
      isPrivate,
      password,
      hostName: valueOf('pc-player-name', this.settings.playerName),
    });
    this.settings.serverUrl = valueOf('pc-server-url', this.settings.serverUrl);
    this.settings.playerName = valueOf('pc-player-name', this.settings.playerName);
    await this.callbacks.onEnterServer?.(result);
  }

  async joinServer(code = valueOf('pc-code')) {
    this.syncNetwork();
    const cleanCode = String(code || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(cleanCode)) throw new Error('Informe um código de 6 caracteres.');
    const result = await this.network.joinServer(cleanCode, {
      playerName: valueOf('pc-player-name', this.settings.playerName),
      password: valueOf('pc-join-password'),
    });
    this.settings.serverUrl = valueOf('pc-server-url', this.settings.serverUrl);
    this.settings.playerName = valueOf('pc-player-name', this.settings.playerName);
    await this.callbacks.onEnterServer?.(result);
  }

  submitActive() {
    if (this.activeTab === 'color') {
      this.applyColor();
      return;
    }
    if (this.activeTab === 'config') {
      this.saveConfig();
      return;
    }
    const focused = document.activeElement;
    if (focused?.id === 'pc-code' || focused?.id === 'pc-join-password') this.joinServer().catch((error) => this.callbacks.onError?.(error));
    else if (focused?.id === 'pc-server-name' || focused?.id === 'pc-password' || focused?.id === 'pc-max' || focused?.id === 'pc-visibility') this.createServer().catch((error) => this.callbacks.onError?.(error));
    else this.joinServer().catch((error) => this.callbacks.onError?.(error));
  }

  handleClick(event) {
    const tab = event.target.closest('[data-tab]');
    if (tab) {
      this.activeTab = tab.dataset.tab;
      this.render();
      this.element.querySelector(`[data-tab="${this.activeTab}"]`)?.focus();
      return;
    }
    if (event.target.closest('#close-pc')) {
      this.close();
      return;
    }
    const color = event.target.closest('[data-color]');
    if (color) {
      this.pendingColor = color.dataset.color;
      this.updateColorSelection();
      return;
    }
    const joinCode = event.target.closest('[data-join-code]');
    if (joinCode) {
      const codeInput = document.getElementById('pc-code');
      if (codeInput) codeInput.value = joinCode.dataset.joinCode;
      this.joinServer(joinCode.dataset.joinCode).catch((error) => this.callbacks.onError?.(error));
      return;
    }
    const key = event.target.closest('[data-key]');
    if (key) {
      this.pressVirtualKey(key.dataset.key);
      return;
    }
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    try {
      if (action === 'create') this.createServer().catch((error) => this.callbacks.onError?.(error));
      if (action === 'join') this.joinServer().catch((error) => this.callbacks.onError?.(error));
      if (action === 'refresh') this.refreshServers();
      if (action === 'apply-color') this.applyColor();
      if (action === 'save-config') this.saveConfig();
      if (action === 'layout') this.callbacks.onLayout?.();
    } catch (error) {
      this.callbacks.onError?.(error);
    }
  }

  renderKeyboard() {
    this.keyboard.innerHTML = KEY_ROWS.flat().map((key) => `<button type="button" class="key-button" data-key="${key}" tabindex="-1">${key === '←' ? '←' : key === '→' ? '→' : key === '↑' ? '↑' : key === '↓' ? '↓' : key}</button>`).join('');
  }

  pressVirtualKey(key) {
    if (['←', '→', '↑', '↓'].includes(key)) {
      const keys = [...this.keyboard.querySelectorAll('[data-key]')];
      const current = keys.indexOf(document.activeElement);
      const direction = key === '←' || key === '↑' ? -1 : 1;
      const next = keys[(Math.max(0, current) + direction + keys.length) % keys.length];
      next?.focus();
      return;
    }
    if (key === 'BACK') {
      if (this.keyboardTarget) this.keyboardTarget.value = this.keyboardTarget.value.slice(0, -1);
      return;
    }
    if (key === 'ENTER') {
      this.submitActive();
      return;
    }
    if (this.keyboardTarget) {
      this.keyboardTarget.value += key;
      this.keyboardTarget.focus();
      this.keyboardTarget.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  handleKey(event) {
    if (!this.openState) return false;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
      return true;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const active = document.activeElement;
      if (active?.matches('[data-key]')) this.pressVirtualKey(active.dataset.key);
      else if (active?.matches('[data-color]')) this.applyColor();
      else if (active?.matches('button')) active.click();
      else this.submitActive();
      return true;
    }
    if (!event.key.startsWith('Arrow')) return false;
    event.preventDefault();
    const active = document.activeElement;
    if (active?.matches('[data-key]')) {
      this.pressVirtualKey(event.key === 'ArrowLeft' ? '←' : event.key === 'ArrowRight' ? '→' : event.key === 'ArrowUp' ? '↑' : '↓');
      return true;
    }
    if (active?.matches('.pc-tab') && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      const tabs = [...this.element.querySelectorAll('.pc-tab')];
      const index = tabs.indexOf(active);
      const next = tabs[(index + (event.key === 'ArrowLeft' ? -1 : 1) + tabs.length) % tabs.length];
      this.activeTab = next.dataset.tab;
      this.render();
      this.element.querySelector(`[data-tab="${this.activeTab}"]`)?.focus();
      return true;
    }
    const elements = [...this.element.querySelectorAll('button, input, select')].filter((element) => !element.disabled && element.tabIndex !== -1);
    const next = nextNavigationElement(elements, active, event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1);
    next?.focus();
    return true;
  }
}
