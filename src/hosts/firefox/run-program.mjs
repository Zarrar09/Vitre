// Starts another program.

function prepared(win, program) {
  const { Cc, Ci } = win, file = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile), process = Cc['@mozilla.org/process/util;1'].createInstance(Ci.nsIProcess);
  file.initWithPath(program);
  process.init(file);
  return process;
}

// It goes on by itself, also when the browser closes.
export const start = (win, program, args) => prepared(win, program).runw(false, args, args.length);

// Resolves to what it ended with, or to -1 when it did not start.
export function outcome(win, program, args) {
  const process = prepared(win, program);
  return new Promise(resolve => process.runwAsync(args, args.length, { observe: (_, topic) => resolve(topic === 'process-finished' ? process.exitValue : -1) }));
}
