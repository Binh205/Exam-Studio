const CHEVRON_SVG = `<svg class="cs-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`;
const CHECK_SVG = `<svg class="cs-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`;

let activeMenu: { menu: HTMLElement; trigger: HTMLButtonElement; cleanup: () => void } | null = null;

export function closeCustomSelect(): void {
  if (!activeMenu) return;
  const current = activeMenu;
  activeMenu = null;
  current.trigger.setAttribute('aria-expanded', 'false');
  current.trigger.classList.remove('is-open');
  current.menu.remove();
  current.cleanup();
}

function positionMenu(trigger: HTMLElement, menu: HTMLElement): void {
  const rect = trigger.getBoundingClientRect();
  const minW = Math.max(rect.width, 140);
  menu.style.minWidth = `${Math.round(minW)}px`;
  menu.style.visibility = 'hidden';
  const mh = menu.offsetHeight || 160;
  const mw = menu.offsetWidth || minW;
  const pad = 10;

  let left = rect.left;
  if (left + mw > window.innerWidth - pad) {
    left = Math.max(pad, rect.right - mw);
  }
  let top = rect.bottom + 6;
  if (top + mh > window.innerHeight - pad && rect.top - mh - 6 > pad) {
    top = rect.top - mh - 6;
  }
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
  menu.style.visibility = '';
}

function openMenu(select: HTMLSelectElement, trigger: HTMLButtonElement, labelEl: HTMLElement): void {
  if (activeMenu?.trigger === trigger) {
    closeCustomSelect();
    return;
  }
  closeCustomSelect();
  if (select.disabled) return;

  const menu = document.createElement('div');
  menu.className = 'cs-menu';
  menu.setAttribute('role', 'listbox');

  for (const option of [...select.options]) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'cs-option';
    item.setAttribute('role', 'option');
    const isSelected = option.value === select.value;
    item.setAttribute('aria-selected', String(isSelected));
    if (isSelected) item.classList.add('is-selected');
    if (option.disabled) item.disabled = true;

    const text = document.createElement('span');
    text.textContent = option.textContent ?? '';
    item.appendChild(text);
    if (isSelected) {
      item.insertAdjacentHTML('beforeend', CHECK_SVG);
    }

    item.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      if (select.value !== option.value) {
        select.value = option.value;
        labelEl.textContent = option.textContent ?? '';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      closeCustomSelect();
      trigger.focus();
    });
    menu.appendChild(item);
  }

  // Mount inside open <dialog> if trigger is in one, so it stays in the top layer!
  const host = trigger.closest('dialog') ?? document.body;
  host.appendChild(menu);

  trigger.setAttribute('aria-expanded', 'true');
  trigger.classList.add('is-open');
  positionMenu(trigger, menu);

  const onOutside = (event: MouseEvent) => {
    const target = event.target as Node;
    if (!menu.contains(target) && !trigger.contains(target)) closeCustomSelect();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeCustomSelect();
      trigger.focus();
    }
  };
  const onScroll = (event: Event) => {
    if (event.target instanceof Node && menu.contains(event.target)) return;
    closeCustomSelect();
  };

  setTimeout(() => {
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', closeCustomSelect);
  }, 0);

  activeMenu = {
    menu,
    trigger,
    cleanup: () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', closeCustomSelect);
    },
  };
}

export function enhanceSelects(container: ParentNode): void {
  closeCustomSelect();
  const selects = [...container.querySelectorAll<HTMLSelectElement>('select')];
  for (const select of selects) {
    if (select.dataset.csEnhanced === '1' || select.multiple) continue;
    select.dataset.csEnhanced = '1';

    const wrap = document.createElement('div');
    wrap.className = 'cs-wrap';
    // Copy layout-relevant classes from the select to the trigger
    const extraClasses = [...select.classList].filter(c => c !== 'cs-native');

    select.parentNode?.insertBefore(wrap, select);
    wrap.appendChild(select);
    select.classList.add('cs-native');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = ['cs-trigger', ...extraClasses].join(' ');
    trigger.disabled = select.disabled;
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    if (select.getAttribute('aria-label')) {
      trigger.setAttribute('aria-label', select.getAttribute('aria-label')!);
    }

    const label = document.createElement('span');
    label.className = 'cs-label';
    label.textContent = select.selectedOptions[0]?.textContent ?? '';
    trigger.appendChild(label);
    trigger.insertAdjacentHTML('beforeend', CHEVRON_SVG);
    wrap.appendChild(trigger);

    trigger.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      openMenu(select, trigger, label);
    });

    select.addEventListener('change', () => {
      label.textContent = select.selectedOptions[0]?.textContent ?? '';
    });
  }
}
