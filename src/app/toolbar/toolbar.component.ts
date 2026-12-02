import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  input,
  OnDestroy,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  NgbDropdown,
  NgbDropdownItem,
  NgbDropdownMenu,
  NgbDropdownToggle,
} from '@ng-bootstrap/ng-bootstrap';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { groupTemplates, listTemplates, Template } from '../templates';
import { Project, sameProject } from '../projects';
import { THEMES, ThemeChoice } from '../theme';
import type { WorkProgress } from '../services/work-tracker.service';
import type { CloudUser } from '../projects/cloud-projects.service';

/**
 * The narrowest window (px) where a group's templates show beside the
 * Templates menu; in narrower ones they take its place (the stylesheet's
 * `max-width` query agrees).
 */
const FLYOUT_WIDTH = 800;

/** An entry in the G-code button's menu. */
export type JobAction = {
  id: string;
  label: string;
  description: string;
  /** A small button beside the entry, for its settings. */
  settings?: { id: string; label: string };
};

/**
 * The app's header, across the editor and the preview: the project being
 * worked on (its name, whether it's saved, the saved projects) on the left,
 * starting another one and the G-code on the right.
 */
@Component({
  selector: 'app-toolbar',
  imports: [
    NgbDropdown,
    NgbDropdownToggle,
    NgbDropdownMenu,
    NgbDropdownItem,
    DatePipe,
    NgTemplateOutlet,
  ],
  template: `
    <header #toolbar class="toolbar">
      <a
        class="brand"
        href="https://github.com/andrei-tatar/cnc-utils"
        target="_blank"
        rel="noopener"
        title="The source code on GitHub"
      >
        <img class="brand_logo" src="favicon.svg" alt="" />
        <span class="app-name">CNC Utils</span>
      </a>
      <span class="separator" aria-hidden="true"></span>

      <div
        ngbDropdown
        placement="bottom-start bottom-end"
        class="d-inline-block"
        (openChange)="$event && projectsOpened.emit()"
      >
        <button
          ngbDropdownToggle
          class="btn btn-sm project"
          type="button"
          title="Projects saved in this browser or in Firebase: open, save as, copy or delete"
          aria-label="Projects"
        >
          <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M1.5 4V12.5h13V5.5H7.5L6 4z" />
          </svg>
          <span
            class="project_name"
            [class.project_name--untitled]="!project()"
          >
            {{ project()?.name || workName() || 'Untitled project' }}
          </span>
        </button>
        <div ngbDropdownMenu class="menu">
          <h6 class="dropdown-header menu_header">
            Projects saved in this browser
          </h6>
          <button ngbDropdownItem type="button" (click)="saveAs.emit()">
            <span class="menu_name">Save as new project…</span>
          </button>
          @for (saved of projects(); track saved.id) {
            <ng-container
              [ngTemplateOutlet]="row"
              [ngTemplateOutletContext]="{ $implicit: saved }"
            />
          } @empty {
            <p class="menu_empty">No saved projects yet.</p>
          }

          <h6 class="dropdown-header menu_header">Firebase</h6>
          @if (cloudUser(); as user) {
            <div class="menu_account">
              <span class="menu_account_name" [title]="user.email">
                {{ user.email || user.name }}
              </span>
              <button
                ngbDropdownItem
                type="button"
                class="menu_sign-out"
                (click)="signOut.emit()"
              >
                Sign out
              </button>
            </div>
            <button ngbDropdownItem type="button" (click)="saveAsCloud.emit()">
              <span class="menu_name">Save as new project…</span>
            </button>
            @if (cloudProjects(); as kept) {
              @for (saved of kept; track saved.id) {
                <ng-container
                  [ngTemplateOutlet]="row"
                  [ngTemplateOutletContext]="{ $implicit: saved }"
                />
              } @empty {
                <p class="menu_empty">No projects in Firebase yet.</p>
              }
            } @else {
              <p class="menu_empty">Reading the projects…</p>
            }
          } @else if (cloudUser() === null) {
            <button ngbDropdownItem type="button" (click)="signIn.emit()">
              <span class="menu_name">Sign in with Google</span>
              <span class="menu_description"
                >Projects kept in Firebase are there in every browser you sign
                in from.</span
              >
            </button>
          } @else {
            <p class="menu_empty">Connecting…</p>
          }

          <ng-template #row let-saved>
            <div class="menu_row" [class.menu_row--current]="isOpen(saved)">
              <button
                ngbDropdownItem
                type="button"
                class="menu_open"
                [title]="
                  isOpen(saved)
                    ? 'Open again as last saved'
                    : 'Open (replaces the current project)'
                "
                (click)="openProject.emit(saved)"
              >
                <span class="menu_name">
                  {{ saved.name }}
                  @if (isOpen(saved)) {
                    <span class="menu_badge">
                      {{ pending() ? 'Open · unsaved changes' : 'Open' }}
                    </span>
                  }
                </span>
                <span class="menu_description"
                  >Saved {{ saved.savedAt | date: 'd MMM y, HH:mm' }}</span
                >
              </button>
              @if (saved.cloud || cloudUser()) {
                <button
                  ngbDropdownItem
                  type="button"
                  class="menu_action"
                  [attr.aria-label]="
                    'Copy project ' + saved.name + ' to ' + other(saved)
                  "
                  [title]="'Copy to ' + other(saved)"
                  (click)="
                    transferProject.emit({ project: saved, move: false })
                  "
                >
                  <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M5.5 5.5h8v8h-8zM2.5 10.5v-8h8" />
                  </svg>
                </button>
                <button
                  ngbDropdownItem
                  type="button"
                  class="menu_action"
                  [attr.aria-label]="
                    'Move project ' + saved.name + ' to ' + other(saved)
                  "
                  [title]="'Move to ' + other(saved)"
                  (click)="transferProject.emit({ project: saved, move: true })"
                >
                  <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
                    @if (saved.cloud) {
                      <path d="M8 2v8M4.5 6.5 8 10l3.5-3.5M2.5 13.5h11" />
                    } @else {
                      <path
                        d="M4.5 13.5a3 3 0 0 1-.4-5.97 4 4 0 0 1 7.8 0 3 3 0 0 1-.4 5.97M8 14V8.5M5.8 10.6 8 8.4l2.2 2.2"
                      />
                    }
                  </svg>
                </button>
              }
              <button
                ngbDropdownItem
                type="button"
                class="menu_action menu_delete"
                [attr.aria-label]="'Delete project ' + saved.name"
                [title]="
                  saved.cloud
                    ? 'Delete this project from Firebase'
                    : 'Delete this project'
                "
                (click)="deleteProject.emit(saved)"
              >
                <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
                  <path
                    d="M2.5 4.5h11M6.5 4.5V3h3v1.5M4 4.5l.7 8.5h6.6l.7-8.5M6.7 7v4M9.3 7v4"
                  />
                </svg>
              </button>
            </div>
          </ng-template>
        </div>
      </div>

      @if (status(); as s) {
        <span
          class="status"
          [class.status--pending]="pending()"
          role="status"
          [title]="s"
        >
          <span class="status_dot" aria-hidden="true"></span>
          <span class="status_text">{{ s }}</span>
        </span>
      }
      <button
        class="btn btn-sm toolbar_button"
        [class.btn-outline-primary]="pending()"
        [class.btn-outline-secondary]="!pending()"
        type="button"
        [title]="saveTitle()"
        aria-label="Save project"
        [disabled]="!pending()"
        (click)="save.emit()"
      >
        <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M2.5 2.5h9l2 2v9h-11zM5 2.5v3.5h5.5V2.5M5 13.5V9.5h6v4" />
        </svg>
        <span class="label">Save</span>
      </button>
      <span class="history" role="group" aria-label="History">
        <button
          class="btn btn-sm btn-outline-secondary toolbar_button"
          type="button"
          title="Undo (Ctrl+Z)"
          aria-label="Undo"
          [disabled]="!canUndo()"
          (click)="undo.emit()"
        >
          <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M5.5 3 2.5 6l3 3M2.5 6h7a4 4 0 0 1 0 8H7" />
          </svg>
        </button>
        <button
          class="btn btn-sm btn-outline-secondary toolbar_button"
          type="button"
          title="Redo (Ctrl+Shift+Z or Ctrl+Y)"
          aria-label="Redo"
          [disabled]="!canRedo()"
          (click)="redo.emit()"
        >
          <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M10.5 3l3 3-3 3M13.5 6h-7a4 4 0 0 0 0 8H9" />
          </svg>
        </button>
      </span>

      @if (working()) {
        @let p = progress();
        <span
          class="working"
          role="status"
          [title]="p ? workingText(p) : 'Working…'"
        >
          <span
            class="spinner-border spinner-border-sm"
            aria-hidden="true"
          ></span>
          <span class="working_label">{{
            p ? workingText(p) : 'Working…'
          }}</span>
          @if (p?.stoppable) {
            <button
              class="btn btn-sm btn-link working_stop"
              type="button"
              title="Stop working out toolpaths, reliefs and the simulation"
              aria-label="Stop"
              (click)="stop.emit()"
            >
              <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
                <rect x="4" y="4" width="8" height="8" rx="1" />
              </svg>
            </button>
          }
        </span>
      } @else if (stopped()) {
        <button
          class="btn btn-sm btn-outline-warning toolbar_button"
          type="button"
          title="Work out again what was stopped"
          (click)="resumeWork.emit()"
        >
          <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M13 8a5 5 0 1 1-1.5-3.5M13 2.5v3h-3" />
          </svg>
          <span class="label">Work it out</span>
        </button>
      }

      <span class="toolbar_spacer"></span>

      <button
        class="btn btn-sm btn-outline-secondary toolbar_button new-button"
        type="button"
        title="Start a new, empty project"
        aria-label="New project"
        (click)="newProject.emit()"
      >
        <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3.5 1.5h6l3 3v10h-9zM9.5 1.5v3h3M8 7v5M5.5 9.5h5" />
        </svg>
        <span class="label secondary-label">New</span>
      </button>
      @if (templates().length) {
        <div
          ngbDropdown
          #templatesDropdown="ngbDropdown"
          placement="bottom-end bottom-start"
          autoClose="outside"
          class="d-inline-block"
          (openChange)="!$event && openGroup.set(null)"
        >
          <button
            ngbDropdownToggle
            class="btn btn-sm btn-outline-secondary toolbar_button"
            type="button"
            title="Start from a template (replaces the current project)"
            aria-label="Templates"
          >
            <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M2.5 2.5h4.5v4.5h-4.5zM9 2.5h4.5v4.5H9zM2.5 9h4.5v4.5h-4.5zM9 9h4.5v4.5H9z"
              />
            </svg>
            <span class="label secondary-label">Templates</span>
          </button>
          <div
            ngbDropdownMenu
            class="menu templates-menu"
            [class.templates-menu--open]="openGroup()"
          >
            <h6 class="dropdown-header menu_header">
              Opens in place of the current project
            </h6>
            <div class="menu_groups">
              @for (group of templateGroups(); track group.group) {
                <button
                  ngbDropdownItem
                  type="button"
                  class="menu_group"
                  aria-haspopup="menu"
                  [attr.aria-expanded]="openGroup() === group.group"
                  [class.menu_group--open]="openGroup() === group.group"
                  (mouseenter)="hoverGroup(group.group)"
                  (click)="showGroup(group.group, $event.detail === 0)"
                  (keydown.arrowleft)="
                    showGroup(group.group, true); $event.preventDefault()
                  "
                >
                  <span class="menu_group_text">
                    <span class="menu_name">{{ group.group }}</span>
                    <span class="menu_description">{{
                      groupSummary(group.templates)
                    }}</span>
                  </span>
                  <svg
                    class="icon menu_group_chevron"
                    viewBox="0 0 16 16"
                    aria-hidden="true"
                  >
                    <path d="M10 3.5 5.5 8l4.5 4.5" />
                  </svg>
                </button>
              }
            </div>
            @if (openTemplates(); as open) {
              <div
                #submenu
                class="submenu"
                role="menu"
                [attr.aria-label]="open.group"
              >
                <button
                  type="button"
                  class="dropdown-item submenu_back"
                  (click)="backToGroups()"
                >
                  <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M10 3.5 5.5 8l4.5 4.5" />
                  </svg>
                  All templates
                </button>
                <div class="submenu_title">{{ open.group }}</div>
                @for (template of open.templates; track template.file) {
                  <button
                    ngbDropdownItem
                    type="button"
                    class="submenu_item"
                    (click)="
                      templatesDropdown.close(); openTemplate.emit(template)
                    "
                    (keydown.arrowright)="backToGroup(open.group, $event)"
                  >
                    <span class="menu_name">{{ template.name }}</span>
                    @if (template.description) {
                      <span class="menu_description">{{
                        template.description
                      }}</span>
                    }
                  </button>
                }
              </div>
            }
          </div>
        </div>
      }
      <button
        class="btn btn-sm btn-outline-secondary toolbar_button"
        type="button"
        title="Load a project from a previously downloaded .nc file"
        aria-label="Load a .nc file"
        (click)="loadFile.emit()"
      >
        <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M8 13.5v-8M4.5 9 8 5.5 11.5 9M2.5 2.5h11" />
        </svg>
        <span class="label secondary-label">Load .nc</span>
      </button>
      <div
        ngbDropdown
        placement="bottom-end bottom-start"
        class="d-inline-block"
      >
        <button
          ngbDropdownToggle
          class="btn btn-sm btn-outline-secondary toolbar_button theme-button"
          type="button"
          title="Theme: light or dark"
          aria-label="Theme"
        >
          <ng-container
            [ngTemplateOutlet]="themeIcon"
            [ngTemplateOutletContext]="{ $implicit: theme() }"
          />
        </button>
        <div ngbDropdownMenu class="theme-menu">
          @for (option of THEMES; track option.id) {
            <button
              ngbDropdownItem
              type="button"
              class="theme-menu_item"
              role="menuitemradio"
              [attr.aria-checked]="theme() === option.id"
              [class.active]="theme() === option.id"
              (click)="themeChange.emit(option.id)"
            >
              <ng-container
                [ngTemplateOutlet]="themeIcon"
                [ngTemplateOutletContext]="{ $implicit: option.id }"
              />
              {{ option.name }}
            </button>
          }
        </div>
        <ng-template #themeIcon let-id>
          <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
            @switch (id) {
              @case ('light') {
                <path
                  d="M8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM8 1.5V3M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"
                />
              }
              @case ('dark') {
                <path d="M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7z" />
              }
              @default {
                <path d="M2 3h12v8H2zM6 13.5h4M8 11v2.5" />
              }
            }
          </svg>
        </ng-template>
      </div>
      <span class="separator" aria-hidden="true"></span>
      <div
        class="btn-group download"
        ngbDropdown
        placement="bottom-end bottom-start"
        role="group"
      >
        <button
          class="btn btn-sm btn-primary toolbar_button"
          type="button"
          [title]="
            sendByDefault()
              ? 'Send the G-code to cncjs (downloading it is in the menu)'
              : 'Download the G-code (the project is embedded in it)'
          "
          [attr.aria-label]="
            sendByDefault() ? 'Send G-code to cncjs' : 'Download G-code'
          "
          [disabled]="working()"
          (click)="sendByDefault() ? send.emit() : download.emit()"
        >
          <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
            @if (sendByDefault()) {
              <path d="M2.5 8 13.5 2.5 10.5 13.5 8 9zM8 9l5.5-6.5" />
            } @else {
              <path d="M8 2v8M4.5 6.5 8 10l3.5-3.5M2.5 13.5h11" />
            }
          </svg>
          <span class="label">G-code</span>
        </button>
        <button
          ngbDropdownToggle
          class="btn btn-sm btn-primary dropdown-toggle-split"
          type="button"
          aria-label="More ways to get the job"
          title="More ways to get the job"
        ></button>
        <div ngbDropdownMenu class="menu">
          <h6 class="dropdown-header menu_header">The job</h6>
          <button
            ngbDropdownItem
            type="button"
            [disabled]="working()"
            (click)="download.emit()"
          >
            <span class="menu_name">{{
              sendByDefault() ? 'Download G-code' : 'G-code'
            }}</span>
            <span class="menu_description"
              >One .nc file, the project embedded in it.</span
            >
          </button>
          <button
            ngbDropdownItem
            type="button"
            [disabled]="working()"
            (click)="downloadPerTool.emit()"
          >
            <span class="menu_name">One file per tool (.zip)</span>
            <span class="menu_description"
              >For machines that can’t change tools mid-job: a file for each
              tool, in order. Fit the tool and set Z zero before each.</span
            >
          </button>
          @for (action of jobActions(); track action.label) {
            @if (action.settings; as settings) {
              <div class="menu_row">
                <button
                  ngbDropdownItem
                  type="button"
                  class="menu_open"
                  [disabled]="working()"
                  (click)="jobAction.emit(action.id)"
                >
                  <span class="menu_name">{{ action.label }}</span>
                  <span class="menu_description">{{ action.description }}</span>
                </button>
                <button
                  ngbDropdownItem
                  type="button"
                  class="menu_action menu_settings"
                  [attr.aria-label]="settings.label"
                  [title]="settings.label"
                  (click)="jobAction.emit(settings.id)"
                >
                  <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
                    <path
                      d="M6.9 3.4 7.1 1.9h1.8l.2 1.5 1.3.6 1.3-1L13 4.3l-1 1.3.6 1.3 1.5.2v1.8l-1.5.2-.6 1.3 1 1.3-1.3 1.3-1.3-1-1.3.6-.2 1.5H7.1l-.2-1.5-1.3-.6-1.3 1L3 11.7l1-1.3-.6-1.3-1.5-.2V7.1l1.5-.2.6-1.3-1-1.3L4.3 3l1.3 1z"
                    />
                    <circle cx="8" cy="8" r="2" />
                  </svg>
                </button>
              </div>
            } @else {
              <button
                ngbDropdownItem
                type="button"
                [disabled]="working()"
                (click)="jobAction.emit(action.id)"
              >
                <span class="menu_name">{{ action.label }}</span>
                <span class="menu_description">{{ action.description }}</span>
              </button>
            }
          }
        </div>
      </div>
    </header>
  `,
  styles: `
    .toolbar {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 12px;
      background: var(--editor-card-bg);
      border-bottom: 1px solid var(--editor-border);

      > :not(.toolbar_spacer) {
        flex: none;
      }
    }

    // The app's name, linking to its source.
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-weight: 600;
      font-size: 0.95rem;
      white-space: nowrap;
      color: inherit;
      text-decoration: none;

      &:hover {
        color: var(--bs-link-hover-color);
      }
    }

    .brand_logo {
      width: 18px;
      height: 18px;
      flex: none;
    }

    .separator {
      width: 1px;
      height: 20px;
      margin: 0 4px;
      background: var(--editor-border);
    }

    .toolbar_spacer {
      flex: 1;
    }

    .history {
      display: inline-flex;
      gap: 2px;

      .toolbar_button {
        --bs-btn-padding-x: 0.4rem;
      }
    }

    .toolbar_button,
    .project {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      white-space: nowrap;
      // As tall with only an icon as with a label beside it.
      min-height: calc(
        1.5em + 2 * var(--bs-btn-padding-y) + 2 * var(--bs-btn-border-width)
      );
    }

    // The project's name, as a menu: looks like a title until hovered.
    .project {
      --bs-btn-padding-x: 0.5rem;
      --bs-btn-hover-bg: var(--editor-hover-bg);
      --bs-btn-active-bg: var(--editor-hover-bg);
      font-weight: 500;
    }

    .project_name {
      max-width: 18em;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .project_name--untitled {
      color: var(--bs-secondary-color);
      font-style: italic;
    }

    .status {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 0.8rem;
      color: var(--bs-secondary-color);
      white-space: nowrap;
    }

    .status_dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--bs-success);
    }

    .status--pending {
      color: var(--bs-warning-text-emphasis);

      .status_dot {
        background: var(--bs-warning);
      }
    }

    .new-button:hover {
      color: var(--bs-danger);
      border-color: var(--bs-danger-border-subtle);
      background: var(--bs-danger-bg-subtle);
    }

    // The theme picker: only its icon, no caret.
    .theme-button {
      --bs-btn-padding-x: 0.4rem;

      &::after {
        display: none;
      }
    }

    .theme-menu {
      min-width: 0;
    }

    .theme-menu_item {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 0.85rem;
    }

    .working {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      margin-left: 6px;
      font-size: 0.8rem;
      color: var(--bs-secondary-color);
    }

    .working_stop {
      --bs-btn-padding-x: 0.25rem;
      --bs-btn-padding-y: 0.1rem;
      color: var(--bs-danger);

      .icon {
        fill: currentColor;
      }
    }

    .icon {
      width: 14px;
      height: 14px;
      flex: none;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.6;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    // Set by fit() when the window is too narrow for everything: first the
    // status and "Working…" texts go (their dots and spinner stay), then the
    // secondary buttons' labels, then every label, and the name gets shorter,
    // then the app's name (its logo stays), then (a phone) the project's
    // name, the logo and the separators.
    .toolbar:not([data-compact='0']) {
      .status_text,
      .working_label {
        display: none;
      }
    }

    .toolbar:is(
        [data-compact='2'],
        [data-compact='3'],
        [data-compact='4'],
        [data-compact='5']
      )
      .secondary-label {
      display: none;
    }

    .toolbar:is([data-compact='3'], [data-compact='4'], [data-compact='5']) {
      .label {
        display: none;
      }

      .project_name {
        max-width: 9em;
      }

      .toolbar_button {
        --bs-btn-padding-x: 0.45rem;
      }
    }

    .toolbar:is([data-compact='4'], [data-compact='5']) .app-name {
      display: none;
    }

    // A phone: the project's name goes too (its button stays: the menu
    // says which it is), and the logo, separators and status dot.
    .toolbar[data-compact='5'] {
      gap: 4px;
      padding: 6px 8px;

      .brand,
      .separator,
      .status,
      .project_name {
        display: none;
      }
    }

    // The menus scroll when taller than the window below the toolbar.
    .menu {
      width: min(360px, calc(100vw - 24px));
      max-height: calc(100vh - 64px);
      overflow-y: auto;
      overscroll-behavior: contain;
      padding: 0 0 4px;
    }

    .menu_header {
      position: sticky;
      top: 0;
      z-index: 1;
      background: var(--bs-dropdown-bg);
      font-size: 0.7rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      padding: 10px 14px 8px;
    }

    .menu .dropdown-item {
      display: block;
      white-space: normal;
      padding: 10px 14px;
      border-top: 1px solid var(--bs-border-color-translucent);
    }

    // Templates: a group per item, its templates in a submenu to the
    // left (the menu opens at the window's right edge); in a narrow window
    // the submenu takes the menu's place instead.
    .templates-menu {
      overflow: visible;
    }

    .menu .menu_group {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .menu_group_text {
      flex: 1;
      min-width: 0;
    }

    .menu_group .menu_description {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .menu_group_chevron {
      flex: none;
      color: var(--bs-secondary-color);
    }

    .menu .menu_group--open {
      background: var(--bs-tertiary-bg);
    }

    .submenu {
      position: absolute;
      top: -1px;
      right: calc(100% + 2px);
      width: min(360px, calc(100vw - 24px));
      max-height: calc(100vh - 64px);
      overflow-y: auto;
      overscroll-behavior: contain;
      padding: 0 0 4px;
      background: var(--bs-dropdown-bg);
      border: var(--bs-dropdown-border-width) solid
        var(--bs-dropdown-border-color);
      border-radius: var(--bs-dropdown-border-radius);
      box-shadow: var(--bs-dropdown-box-shadow);
    }

    .submenu_title {
      position: sticky;
      top: 0;
      z-index: 1;
      background: var(--bs-dropdown-bg);
      padding: 10px 14px 8px;
      font-size: 0.7rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--bs-secondary-color);
    }

    .menu .submenu_back {
      display: none;
      align-items: center;
      gap: 6px;
      font-size: 0.8rem;
      border-top: none;
    }

    @media (max-width: 799.98px) {
      .templates-menu {
        overflow-y: auto;
      }

      .templates-menu--open .menu_groups {
        display: none;
      }

      .submenu {
        position: static;
        width: auto;
        max-height: none;
        overflow: visible;
        padding: 0;
        border: none;
        border-radius: 0;
        box-shadow: none;
      }

      .menu .submenu_back {
        display: flex;
      }
    }

    .menu_name {
      display: block;
      font-size: 0.875rem;
      font-weight: 600;
    }

    .menu_description {
      display: block;
      margin-top: 3px;
      font-size: 0.8rem;
      line-height: 1.4;
      color: var(--bs-secondary-color);
    }

    .menu .dropdown-item:active .menu_description {
      color: inherit;
    }

    .menu_row {
      display: flex;
      border-top: 1px solid var(--bs-border-color-translucent);

      .dropdown-item {
        border-top: none;
      }
    }

    .menu_row--current {
      box-shadow: inset 3px 0 0 var(--bs-primary);
    }

    .menu .menu_open {
      flex: 1;
      min-width: 0;
    }

    .menu .menu_action {
      flex: none;
      width: auto;
      display: flex;
      align-items: center;
      padding: 0 9px;
      color: var(--bs-secondary-color);

      &:hover,
      &:focus {
        color: var(--bs-body-color);
      }
    }

    .menu .menu_settings {
      padding: 0 14px;
      border-left: 1px solid var(--bs-border-color-translucent);
    }

    .menu .menu_delete {
      padding-right: 14px;

      &:hover,
      &:focus {
        color: var(--bs-danger);
        background: var(--bs-danger-bg-subtle);
      }
    }

    // Who's signed in to Firebase, and signing out.
    .menu_account {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 0 6px 6px 14px;
      font-size: 0.8rem;
      color: var(--bs-secondary-color);
    }

    .menu_account_name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .menu .menu_sign-out {
      flex: none;
      width: auto;
      padding: 2px 8px;
      border-top: none;
      border-radius: 4px;
      font-size: 0.8rem;
      color: var(--bs-link-color);
    }

    .menu_badge {
      display: inline-block;
      margin-left: 6px;
      white-space: nowrap;
      font-size: 0.7rem;
      font-weight: 500;
      color: var(--bs-primary);
    }

    .menu_empty {
      margin: 0;
      padding: 10px 14px;
      border-top: 1px solid var(--bs-border-color-translucent);
      font-size: 0.8rem;
      font-style: italic;
      color: var(--bs-secondary-color);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToolbarComponent implements AfterViewInit, OnDestroy {
  /** The template projects (`templates/index.json`); fetched once. */
  readonly templates = signal<Template[]>([]);
  readonly templateGroups = computed(() => groupTemplates(this.templates()));
  /** The group whose templates the Templates menu shows, if any. */
  readonly openGroup = signal<string | null>(null);
  readonly openTemplates = computed(
    () =>
      this.templateGroups().find((g) => g.group === this.openGroup()) ?? null,
  );
  private readonly submenu = viewChild<ElementRef<HTMLElement>>('submenu');
  readonly THEMES = THEMES;
  /** The theme picked (`system` follows the device). */
  readonly theme = input<ThemeChoice>('system');
  readonly themeChange = output<ThemeChoice>();
  /** A computation is running: shows the spinner, blocks the download. */
  readonly working = input(false);
  /** What unsaved work is called (a template's name), '' for nothing. */
  readonly workName = input('');
  /** What's being worked out, while it is (see `WorkTracker.progress$`). */
  readonly progress = input<WorkProgress | null>(null);
  /** Something was stopped, and can be worked out again. */
  readonly stopped = input(false);
  readonly stop = output();
  readonly resumeWork = output();

  /** The progress in a few words: "Carving a relief · 3 / 8". */
  workingText(p: WorkProgress): string {
    const what = p.label.charAt(0).toUpperCase() + p.label.slice(1);
    return p.total > 1 ? `${what} · ${p.done} / ${p.total}` : `${what}…`;
  }
  /** The projects saved in this browser, most recent first. */
  readonly projects = input<Project[]>([]);
  /** Who's signed in to Firebase: null for nobody, undefined when not known yet. */
  readonly cloudUser = input<CloudUser | null | undefined>(null);
  /** Their projects kept there; null while they're being read. */
  readonly cloudProjects = input<Project[] | null>(null);
  /** The saved project being worked on, if any. */
  readonly project = input<Project | null>(null);
  /** Whether there's work not saved as a project. */
  readonly pending = input(false);
  readonly canUndo = input(false);
  readonly canRedo = input(false);
  readonly undo = output();
  readonly redo = output();
  readonly newProject = output();
  readonly loadFile = output();
  readonly openTemplate = output<Template>();
  readonly download = output();
  /** The G-code button sends to cncjs instead of downloading. */
  readonly sendByDefault = input(false);
  /** Send the G-code to cncjs (the G-code button, when that's its default). */
  readonly send = output();
  readonly downloadPerTool = output();
  /** More things to do with the job, in the G-code menu. */
  readonly jobActions = input<JobAction[]>([]);
  readonly jobAction = output<string>();
  /** Save over the current project (or as a new one, when there's none). */
  readonly save = output();
  readonly saveAs = output();
  /** Save as a new project in Firebase. */
  readonly saveAsCloud = output();
  /** Copy or move a project between this browser and Firebase. */
  readonly transferProject = output<{ project: Project; move: boolean }>();
  readonly signIn = output();
  readonly signOut = output();
  readonly openProject = output<Project>();
  readonly deleteProject = output<Project>();
  /** The projects menu was opened: time to read the list again. */
  readonly projectsOpened = output();

  /** Whether the work is saved, in words; nothing for an empty project. */
  readonly status = computed(() => {
    if (this.project()) {
      return this.pending() ? 'Unsaved changes' : 'Saved';
    }
    return this.pending() ? 'Not saved' : '';
  });

  readonly saveTitle = computed(() => {
    const project = this.project();
    if (!this.pending()) {
      return project
        ? `All changes are saved to “${project.name}”${project.cloud ? ' in Firebase' : ''}`
        : 'Nothing to save yet';
    }
    return project
      ? `Save the changes to “${project.name}”${project.cloud ? ' in Firebase' : ''}`
      : 'Save as a project in this browser';
  });

  private readonly toolbar =
    viewChild.required<ElementRef<HTMLElement>>('toolbar');
  private observers: Array<ResizeObserver | MutationObserver> = [];

  constructor() {
    listTemplates().then((templates) => this.templates.set(templates));
  }

  /** Whether a saved project is the one being worked on. */
  isOpen(saved: Project): boolean {
    return sameProject(saved, this.project());
  }

  /** Where a saved project isn't: where it can be copied or moved to. */
  other(saved: Project): string {
    return saved.cloud ? 'this browser' : 'Firebase';
  }

  /** What a group holds, for its item: its templates' names. */
  groupSummary(templates: readonly Template[]): string {
    return templates.map((t) => t.name).join(' · ');
  }

  /**
   * Shows a group's templates; from the keyboard, moves to the first of
   * them.
   */
  showGroup(group: string, focus: boolean) {
    this.openGroup.set(group);
    if (focus) {
      requestAnimationFrame(() =>
        this.submenu()
          ?.nativeElement.querySelector<HTMLElement>('.submenu_item')
          ?.focus(),
      );
    }
  }

  /**
   * Pointing at a group shows its templates beside the menu; not where they
   * take the menu's place (narrow windows) or there's no hovering (touch).
   */
  hoverGroup(group: string) {
    if (
      matchMedia(`(min-width: ${FLYOUT_WIDTH}px) and (hover: hover)`).matches
    ) {
      this.openGroup.set(group);
    }
  }

  /**
   * Back to the groups (narrow windows). Once the click is handled: it
   * removes the submenu, and a click on something no longer in the menu
   * reads as one outside it, closing the menu.
   */
  backToGroups() {
    setTimeout(() => this.openGroup.set(null));
  }

  /** From a template back to its group's item (it's to the right). */
  backToGroup(group: string, event: Event) {
    event.preventDefault();
    const menu = (event.target as HTMLElement).closest('.templates-menu');
    const items = menu?.querySelectorAll<HTMLElement>('.menu_group') ?? [];
    const index = this.templateGroups().findIndex((g) => g.group === group);
    items[index]?.focus();
  }

  ngAfterViewInit() {
    // Refit when the toolbar is resized or its contents change (the
    // "Working…" indicator, the project's name and status).
    const toolbar = this.toolbar().nativeElement;
    const fit = () => this.fit();
    const resize = new ResizeObserver(fit);
    resize.observe(toolbar);
    const mutation = new MutationObserver(fit);
    mutation.observe(toolbar, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    this.observers = [resize, mutation];
    fit();
  }

  ngOnDestroy() {
    this.observers.forEach((o) => o.disconnect());
  }

  /** Use the least compact layout in which everything fits. */
  private fit() {
    const toolbar = this.toolbar().nativeElement;
    for (const level of ['0', '1', '2', '3', '4', '5']) {
      toolbar.dataset['compact'] = level;
      if (this.fits(toolbar)) {
        break;
      }
    }
  }

  /**
   * Whether the last item ends within the toolbar's padding (once the
   * spacer has shrunk away, what doesn't fit pushes it out). Not
   * `scrollWidth`: that counts an open menu, which hangs past the edge
   * while it's being opened or closed (before it's positioned, after it's
   * unpositioned).
   */
  private fits(toolbar: HTMLElement) {
    const last = toolbar.lastElementChild;
    if (!last) {
      return true;
    }
    const end =
      toolbar.getBoundingClientRect().right -
      parseFloat(getComputedStyle(toolbar).paddingRight);
    return last.getBoundingClientRect().right <= end + 0.5;
  }
}
