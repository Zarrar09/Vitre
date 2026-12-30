// In every process that holds pages or extensions: gives back what it only keeps in case, as Firefox
// has it do when the computer runs out of memory (issue #380). See processes.mjs.
export class VitreTidyChild extends JSProcessActorChild {
  receiveMessage() {
    const manager = Cc['@mozilla.org/memory-reporter-manager;1'].getService(Ci.nsIMemoryReporterManager);
    return new Promise(done => manager.minimizeMemoryUsage(() => done(true)));
  }
}
