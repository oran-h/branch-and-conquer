declare const __BUILD_INFO__: { version: string; revision: string };
export const BUILD_INFO = __BUILD_INFO__;
export const BUILD_LABEL = `${BUILD_INFO.version} · ${BUILD_INFO.revision.slice(0, 7)}`;
export const REPOSITORY_URL = "https://github.com/oran-h/branch-and-conquer";
