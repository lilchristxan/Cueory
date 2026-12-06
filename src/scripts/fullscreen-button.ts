import { bindFullscreenButton } from './fullscreen';

document.querySelectorAll<HTMLElement>('[data-fullscreen-toggle]').forEach((button) => bindFullscreenButton(button));
