export class LobbyAppAdapter {
    constructor(api=globalThis.TreeGrowApp) {
        if(!api)throw new Error('主应用尚未提供大厅业务接口');
        this.api=api;
    }
    getAvailableModes(){return this.api.getAvailableModes();}
    getFormState(){return this.api.getFormState();}
    applyFormState(state){return this.api.applyFormState(state);}
    setMode(modeId){return this.api.setMode(modeId);}
    syncModeFields(){return this.api.syncModeFields();}
    syncPlayerFields(){return this.api.syncPlayerFields();}
    syncClockFields(){return this.api.syncClockFields();}
    validateNewMatch(){return this.api.validateNewMatch();}
    startNewMatch(config){return this.api.startNewMatch(config);}
    enterGame(){return this.api.enterGame();}
    cancelPreparedMatch(){return this.api.cancelPreparedMatch?.();}
    resumeMatch(){return this.api.resumeMatch();}
    openRecentReplay(){return this.api.openRecentReplay();}
    getRecentSaveSummary(){return this.api.getRecentSaveSummary();}
    openReplayCenter(){return this.api.openReplayCenter();}
    openLibrary(){return this.api.openLibrary();}
    openGuide(){return this.api.openGuide();}
    openAbout(){return this.api.openAbout();}
    openSettings(){return this.api.openSettings();}
    openTutorial(){return this.api.openTutorial();}
    getAudioController(){return this.api.getAudioController();}
    getGlobalSettings(){return this.api.getGlobalSettings();}
    subscribeSettings(listener){return this.api.subscribeSettings(listener);}
}
