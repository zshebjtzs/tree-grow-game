import { normalizeMatchConfig } from './MatchSides.js';

export class AppState {
    constructor() {
        this.screen = 'menu';
        this.matchConfig = null;
        this.navigationHistory = [];
    }

    navigate(screen) {
        if (!['menu', 'mode-selection', 'setup', 'library', 'guide', 'about', 'settings', 'game', 'result', 'replay'].includes(screen)) {
            throw new TypeError(`Unknown application screen: ${screen}`);
        }
        if (this.screen !== screen) this.navigationHistory.push(this.screen);
        this.screen = screen;
        return screen;
    }

    openModeSelection() { return this.navigate('mode-selection'); }
    openSetup() { return this.navigate('setup'); }
    openLibrary() { return this.navigate('library'); }
    openGuide() { return this.navigate('guide'); }
    openAbout() { return this.navigate('about'); }
    openSettings() { return this.navigate('settings'); }
    back(fallback = 'menu') {
        const previous = this.navigationHistory.pop();
        return this.navigateFromHistory(previous || fallback);
    }
    navigateFromHistory(screen) {
        if (!['menu', 'mode-selection', 'setup', 'library', 'guide', 'about', 'settings', 'game', 'result', 'replay'].includes(screen)) screen = 'menu';
        this.screen = screen;
        return screen;
    }
    openReplay() { return this.navigate('replay'); }

    startMatch(config) {
        this.matchConfig = normalizeMatchConfig(config);
        this.screen = 'game';
        return this.matchConfig;
    }

    returnToMenu() { this.navigationHistory = []; return this.navigateFromHistory('menu'); }
}
