import installRegexpEscapeShim from 'regexp.escape/shim';
installRegexpEscapeShim();

// @ts-expect-error No @types/es-arraybuffer-base64 package in DefinitelyTyped
import installArrayBufferBase64Shim from 'es-arraybuffer-base64/shim';
// eslint-disable-next-line @typescript-eslint/no-unsafe-call -- see ^
installArrayBufferBase64Shim();
