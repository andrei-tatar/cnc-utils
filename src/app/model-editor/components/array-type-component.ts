import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  inject,
  Injector,
  OnDestroy,
  OnInit,
  signal,
  TemplateRef,
  Type,
  ViewChild,
  ChangeDetectionStrategy,
} from '@angular/core';
import { NgComponentOutlet } from '@angular/common';
import { ProjectCommands } from '../../projects/project-commands.service';
import {
  FieldArrayType,
  FormlyFieldConfig,
  FormlyFormOptions,
  FormlyModule,
} from '@ngx-formly/core';
import { FormGroup } from '@angular/forms';
import { pristine } from '../pristine-config';
import { generateId } from '../../../util';
import {
  NgbCollapseModule,
  NgbModal,
  NgbModalRef,
} from '@ng-bootstrap/ng-bootstrap';
import { rootModel } from '../shapes/describe';
import { resolvedItem } from '../variables/field';
import { ConfirmDialogComponent } from './confirm-dialog.component';
import {
  collapsedSections$,
  readCollapsedSections,
  writeCollapsedSections,
} from './collapsed-sections';
import { Subscription } from 'rxjs';
import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';

/**
 * A button in a list's header (`props.headerActions`), e.g. the tool
 * library. `run` gets the list's items and ways to add one or replace them
 * all. `icon` is SVG path data on a 16 × 16 grid (books when there's none).
 */
export type HeaderAction = {
  label: string;
  title: string;
  icon?: string;
  run(context: {
    injector: Injector;
    /** The list's field. */
    field: FormlyFieldConfig;
    items: any[];
    /** Add an item (a new id is given to it). */
    add(item: object): Promise<void>;
    /** Put these items in place of the list's (new ids are given to them). */
    replace(items: object[]): Promise<void>;
  }): void;
};

/**
 * A button in each item's header (`props.itemActions`), e.g. exporting a
 * shape. `icon` is SVG path data on a 16 × 16 grid.
 */
export type ItemAction = {
  title: string;
  icon: string;
  /** Whether it's shown for `item` (always, without). */
  shown?(item: any, field: FormlyFieldConfig): boolean;
  run(context: {
    injector: Injector;
    /** The list's field. */
    field: FormlyFieldConfig;
    item: any;
    /** What the item's header shows as its name. */
    name: string;
  }): void;
};

/**
 * `props.itemDialog`: the list's items are edited in a dialog instead of in
 * the list (tools) — a click on an item opens it, with the item's fields
 * and, beside them, `aside`: a component given the item, its expressions
 * worked out, as its `item` input (a drawing of the tool).
 */
export type ItemDialog = {
  aside?: () => Promise<Type<unknown>>;
};

/** A section of the editor with this many items gets a filter box. */
export const FILTER_FROM = 8;

@Component({
  imports: [FormlyModule, NgbCollapseModule, DragDropModule, NgComponentOutlet],
  styles: `
    :host {
      display: block;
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

      .dots {
        fill: currentColor;
        stroke: none;
      }
    }

    .list {
      --accent-base: var(--bs-secondary);
      --accent: color-mix(
        in srgb,
        var(--accent-base) var(--editor-accent-strength, 100%),
        #fff
      );
      border-left: 3px solid var(--accent);
      border-radius: 6px;
      background: var(--editor-nested-bg);
      padding: 6px 8px 8px;
      margin: 4px 0 8px;
    }

    .list--root {
      border-left: none;
      border-radius: 10px;
      background: var(--editor-section-bg);
      border: 1px solid var(--editor-border);
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
      padding: 0;
      margin: 0 0 12px;
      // Clipped, not a scroll box: an open item's header stays in view.
      overflow: clip;
    }

    .list_header {
      display: flex;
      align-items: center;
      gap: 6px;
      min-height: 30px;
    }

    // Set by fitHeader() when the header is too narrow for everything:
    // drop Clear's label first, then Add's and the "to fix" wording.
    .list_header[data-compact='1'] .clear-button .button-label,
    .list_header[data-compact='2'] .button-label {
      display: none;
    }

    .list--root > .list_header {
      padding: 8px 10px 8px 12px;
      border-top: 3px solid var(--accent);
      cursor: pointer;
      user-select: none;

      &:hover {
        background: var(--editor-hover-bg);
      }
    }

    // props.foldable: a list inside an item that folds away.
    .list_header--toggle {
      cursor: pointer;
      user-select: none;
    }

    .list_title {
      font-size: 0.75rem;
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--accent);
      // Last resort in very narrow headers: shorten the title, never push
      // the buttons out.
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .list_count,
    .issue-chip,
    .add-button,
    .clear-button,
    .chevron {
      flex: none;
    }

    .list--root > .list_header .list_title {
      font-size: 0.85rem;
    }

    .list_count {
      font-size: 0.7rem;
      font-weight: 600;
      line-height: 1;
      padding: 3px 7px;
      border-radius: 999px;
      color: var(--accent);
      background: color-mix(in srgb, var(--accent) 12%, transparent);
    }

    .list_spacer {
      flex: 1;
    }

    .chevron {
      display: inline-flex;
      color: var(--bs-secondary-color);
      transition: transform 150ms ease;

      &.open {
        transform: rotate(90deg);
      }
    }

    .clear-button {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      --bs-btn-padding-y: 0.15rem;
      --bs-btn-padding-x: 0.45rem;
      --bs-btn-font-size: 0.75rem;
      --bs-btn-color: var(--bs-secondary-color);
      --bs-btn-border-color: transparent;
      --bs-btn-hover-color: var(--bs-danger);
      --bs-btn-hover-bg: var(--bs-danger-bg-subtle);
      --bs-btn-hover-border-color: transparent;
      --bs-btn-disabled-border-color: transparent;
    }

    .add-button {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      --bs-btn-padding-y: 0.15rem;
      --bs-btn-padding-x: 0.5rem;
      --bs-btn-font-size: 0.75rem;
      --bs-btn-font-weight: 500;
      --bs-btn-color: var(--accent);
      --bs-btn-border-color: color-mix(in srgb, var(--accent) 45%, transparent);
      --bs-btn-hover-color: var(--editor-on-accent);
      --bs-btn-hover-bg: var(--accent);
      --bs-btn-hover-border-color: var(--accent);
      --bs-btn-disabled-color: var(--accent);
      --bs-btn-disabled-border-color: color-mix(
        in srgb,
        var(--accent) 30%,
        transparent
      );
    }

    .list_items {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-top: 6px;
    }

    .list--root > .list_items {
      margin: 0;
      padding: 10px;
      border-top: 1px solid var(--editor-border);
    }

    .list_items.collapsed {
      display: none;
    }

    .list_empty {
      font-size: 0.8rem;
      color: var(--bs-secondary-color);
      font-style: italic;
      padding: 4px 2px;
    }

    .item {
      background: var(--editor-card-bg);
      border: 1px solid var(--editor-border);
      border-radius: 8px;
      overflow: clip;
    }

    // Left out by the list's filter.
    .item.item--filtered {
      display: none;
    }

    .issue-chip {
      font-size: 0.7rem;
      font-weight: 600;
      line-height: 1;
      padding: 3px 7px;
      border-radius: 999px;
      white-space: nowrap;
      color: var(--bs-danger-text-emphasis);
      background: var(--bs-danger-bg-subtle);
      border: 1px solid var(--bs-danger-border-subtle);
    }

    // Doubled class: wins over .item--expanded so an open item stays red.
    .item.item--invalid {
      border-color: var(--bs-danger-border-subtle);
      box-shadow: inset 3px 0 0 var(--bs-danger);

      > .item_header {
        background: color-mix(in srgb, var(--bs-danger) 6%, transparent);
      }
    }

    .item--expanded {
      border-color: color-mix(in srgb, var(--accent) 55%, var(--editor-border));
      box-shadow: 0 2px 8px rgba(15, 23, 42, 0.08);
    }

    .item.cdk-drag-preview {
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.25);
    }

    .item.cdk-drag-placeholder {
      opacity: 0.35;
      border-style: dashed;
    }

    .item.cdk-drag-animating,
    .list_items.cdk-drop-list-dragging .item:not(.cdk-drag-placeholder) {
      transition: transform 200ms cubic-bezier(0, 0, 0.2, 1);
    }

    .item_header {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 5px 6px 5px 4px;
      cursor: pointer;
      user-select: none;

      &:hover {
        background: var(--editor-hover-bg);
      }
    }

    // An open item's header stays at the top of the editor while its fields
    // scroll by, so it can be closed (or the next one reached) from there.
    .item--expanded > .item_header {
      position: sticky;
      // Over the scrolling box's padding too, so nothing shows above it.
      top: calc(-1 * var(--editor-scroll-pad, 0px));
      z-index: 2;
      background: var(--editor-card-bg);
      box-shadow: inset 0 0 0 99em color-mix(in srgb, var(--accent) 8%, #0000);
      border-bottom: 1px solid var(--editor-border);
    }

    .drag-handle {
      display: inline-flex;
      cursor: grab;
      padding: 2px 0;
      color: var(--bs-tertiary-color);
      touch-action: none;
      border-radius: 3px;

      &:hover,
      &:focus-visible {
        color: var(--bs-body-color);
      }

      &:focus-visible {
        outline: 2px solid var(--accent, var(--bs-primary));
      }
    }

    .item_header:focus-visible {
      outline: 2px solid var(--accent, var(--bs-primary));
      outline-offset: -2px;
    }

    .item_index {
      min-width: 20px;
      height: 20px;
      padding: 0 5px;
      border-radius: 5px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 0.7rem;
      font-weight: 600;
      color: var(--editor-on-accent);
      background: var(--accent);
    }

    .item_name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 0.875rem;
      font-weight: 500;
    }

    .item_name--auto {
      font-style: italic;
      color: var(--bs-secondary-color);
    }

    .item_type {
      font-size: 0.7rem;
      padding: 2px 7px;
      border-radius: 999px;
      color: var(--bs-secondary-color);
      background: var(--editor-chip-bg);
      white-space: nowrap;
      // The name comes first: the type gives way before it does.
      flex: 0 3 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    // A narrow header (the editor at its usual width): the item's name gets
    // the room, its type shows inside it (and the tag, a rotation, stays).
    .item_header {
      container-type: inline-size;
    }

    @container (max-width: 440px) {
      .item_type:not(.item_tag) {
        display: none;
      }
    }

    .item_tag {
      color: var(--accent);
      font-variant-numeric: tabular-nums;
    }

    .toggle-button {
      display: inline-flex;
      align-items: center;
      --bs-btn-padding-y: 0.25rem;
      --bs-btn-padding-x: 0.35rem;
      --bs-btn-color: var(--accent);
      --bs-btn-border-color: transparent;
      --bs-btn-hover-color: var(--accent);
      --bs-btn-hover-bg: var(--editor-hover-bg);
      --bs-btn-hover-border-color: transparent;

      &.off {
        --bs-btn-color: var(--bs-tertiary-color);
      }

      .switch {
        width: 18px;
      }

      .knob {
        fill: currentColor;
        stroke: none;
      }
    }

    // Hidden shapes / disabled transforms and operations: dimmed so the
    // state shows at a glance.
    .item--off > .item_header {
      .item_index,
      .item_name,
      .item_type {
        opacity: 0.45;
      }

      .item_name {
        text-decoration: line-through;
      }
    }

    .item-action-button {
      display: inline-flex;
      align-items: center;
      --bs-btn-padding-y: 0.25rem;
      --bs-btn-padding-x: 0.35rem;
      --bs-btn-color: var(--bs-tertiary-color);
      --bs-btn-border-color: transparent;
      --bs-btn-hover-color: var(--accent);
      --bs-btn-hover-bg: var(--editor-hover-bg);
      --bs-btn-hover-border-color: transparent;
    }

    .remove-button {
      display: inline-flex;
      align-items: center;
      --bs-btn-padding-y: 0.25rem;
      --bs-btn-padding-x: 0.35rem;
      --bs-btn-color: var(--bs-tertiary-color);
      --bs-btn-border-color: transparent;
      --bs-btn-hover-color: var(--bs-danger);
      --bs-btn-hover-bg: var(--bs-danger-bg-subtle);
      --bs-btn-hover-border-color: transparent;
    }

    // props.inline: an item is one row of fields, always shown.
    .item--inline {
      display: flex;
      align-items: flex-start;
      gap: 4px;
      padding: 3px 4px;
      overflow: visible;

      // As tall as the inputs, so they line up with the first line of
      // fields (an error message may show below).
      > .drag-handle,
      > .remove-button {
        height: 30px;
        padding-top: 0;
        padding-bottom: 0;
        align-items: center;
      }

      &.item--invalid {
        background: color-mix(
          in srgb,
          var(--bs-danger) 4%,
          var(--editor-card-bg)
        );
      }
    }

    .item_inline-fields {
      flex: 1;
      min-width: 0;
    }

    .list_description {
      font-size: 0.75rem;
      color: var(--bs-secondary-color);
      padding: 0 2px 6px;
    }

    // The dialog is outside the list: it has the list's accent itself.
    .item-dialog_title,
    .item-dialog {
      --accent-base: var(--bs-secondary);
      --accent: color-mix(
        in srgb,
        var(--accent-base) var(--editor-accent-strength, 100%),
        #fff
      );
    }

    .item-dialog_title {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      font-size: 1rem;
      font-weight: 600;
      margin: 0;

      .item_name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    }

    .item-dialog {
      display: flex;
      align-items: flex-start;
      gap: 16px;
    }

    .item-dialog_aside {
      flex: none;
      width: 300px;
      position: sticky;
      top: 0;
    }

    .item-dialog_form {
      flex: 1;
      min-width: 0;
    }

    @media (max-width: 767.98px) {
      .item-dialog {
        flex-direction: column;
        align-items: stretch;
      }

      .item-dialog_aside {
        position: static;
        width: auto;
        max-width: 300px;
        align-self: center;
      }
    }

    .item_body {
      display: none;
      padding: 8px 10px 4px;

      &.visible {
        display: block;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (only) {
      <!-- A dialog's draft of the list: just the item it edits. -->
      @if (onlyField; as item) {
        <formly-field [field]="item"></formly-field>
      }
    } @else {
      <div
        class="list"
        [class.list--root]="collapsible"
        [style.--accent-base]="props['accent']"
      >
        <div
          #header
          class="list_header"
          [class.list_header--toggle]="foldable && !collapsible"
          (click)="foldable && toggleCollapsed()"
          (keydown.enter)="foldable && onToggleKey($event)"
          (keydown.space)="foldable && onToggleKey($event)"
          [attr.role]="foldable ? 'button' : null"
          [attr.tabindex]="foldable ? 0 : null"
          [attr.aria-expanded]="foldable ? !collapsed : null"
        >
          @if (foldable) {
            <span class="chevron" [class.open]="!collapsed"
              ><svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M6 3.5 10.5 8 6 12.5" /></svg
            ></span>
          }
          <span class="list_title">{{ props.label }}</span>
          <span class="list_count">{{ field.fieldGroup?.length ?? 0 }}</span>
          @if (invalidCount; as count) {
            <span
              class="issue-chip"
              [title]="
                count +
                ' ' +
                (count === 1 ? itemLabel : props.label) +
                ' need attention'
              "
              >⚠ {{ count }}<span class="button-label"> to fix</span></span
            >
          }
          <span class="list_spacer"></span>
          @for (action of headerActions; track action.label) {
            <button
              class="btn btn-sm add-button"
              type="button"
              (click)="$event.stopPropagation(); runAction(action)"
              [title]="action.title"
              [attr.aria-label]="action.title"
            >
              <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
                <path
                  [attr.d]="
                    action.icon ??
                    'M3 2.5h3v11H3zM7 2.5h3v11H7zM11 3.2l2.6-.7 2.4 10.6-2.6.7z'
                  "
                />
              </svg>
              <span class="button-label">{{ action.label }}</span>
            </button>
          }
          @if (openIndex >= 0) {
            <button
              class="btn btn-sm clear-button"
              type="button"
              (click)="$event.stopPropagation(); closeOpenItem()"
              [title]="'Close the open ' + itemLabel"
              [attr.aria-label]="'Close the open ' + itemLabel"
            >
              <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M4 6.5 8 3l4 3.5M4 9.5 8 13l4-3.5" />
              </svg>
              <span class="button-label">Close</span>
            </button>
          }
          <button
            class="btn btn-sm add-button"
            type="button"
            (click)="$event.stopPropagation(); addNewItem()"
            [disabled]="!isValid"
            [title]="
              isValid
                ? 'Add ' + itemLabel
                : 'Fix the invalid fields before adding'
            "
            [attr.aria-label]="'Add ' + itemLabel"
          >
            <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 3v10M3 8h10" />
            </svg>
            <span class="button-label">Add {{ itemLabel }}</span>
          </button>
          <button
            class="btn btn-sm clear-button"
            type="button"
            (click)="$event.stopPropagation(); confirmClear()"
            [disabled]="!field.fieldGroup?.length"
            [title]="'Remove all ' + props.label"
            [attr.aria-label]="'Clear all ' + props.label"
          >
            <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
            <span class="button-label">Clear</span>
          </button>
        </div>

        <span class="visually-hidden" aria-live="polite">{{
          announcement()
        }}</span>
        <div
          class="list_items"
          [class.collapsed]="foldable && collapsed"
          cdkDropList
          cdkDropListLockAxis="y"
          [cdkDropListDisabled]="filtering"
          (cdkDropListDropped)="drop($event)"
        >
          @if (inline && props.description) {
            <div class="list_description">{{ props.description }}</div>
          }
          @if (filterable) {
            <div class="list_filter">
              <input
                type="search"
                class="form-control"
                autocomplete="off"
                spellcheck="false"
                [placeholder]="'Find ' + props.label + '…'"
                [attr.aria-label]="'Find ' + props.label"
                [value]="filterText"
                (input)="filterText = $any($event.target).value"
                (keydown.escape)="clearFilter($event)"
              />
              @if (filtering) {
                <span class="list_filter-count" aria-live="polite"
                  >{{ shownCount }} of {{ field.fieldGroup?.length ?? 0 }}</span
                >
              }
            </div>
            @if (filtering && !shownCount) {
              <div class="list_empty">
                No {{ props.label }} match “{{ filterText.trim() }}”.
              </div>
            }
          }
          @for (field of field.fieldGroup; track $index) {
            @let problems = issues(field);
            @if (inline) {
              <div
                class="item item--inline"
                [class.item--invalid]="problems.length"
                [class.item--filtered]="!shows(field.model)"
                cdkDrag
              >
                <span
                  class="drag-handle"
                  cdkDragHandle
                  title="drag (or Alt+↑ / Alt+↓) to reorder"
                  role="button"
                  tabindex="0"
                  [attr.aria-label]="
                    'Move ' + itemLabel + ' ' + itemName(field.model)
                  "
                  [attr.aria-keyshortcuts]="'Alt+ArrowUp Alt+ArrowDown'"
                  (keydown)="onMoveKey($event, $index)"
                  ><svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
                    <g class="dots">
                      <circle cx="6" cy="4" r="1.2" />
                      <circle cx="10" cy="4" r="1.2" />
                      <circle cx="6" cy="8" r="1.2" />
                      <circle cx="10" cy="8" r="1.2" />
                      <circle cx="6" cy="12" r="1.2" />
                      <circle cx="10" cy="12" r="1.2" />
                    </g></svg
                ></span>
                <div class="item_inline-fields">
                  <formly-field [field]="field"></formly-field>
                </div>
                <button
                  class="btn btn-sm remove-button"
                  type="button"
                  [title]="'Remove ' + itemLabel"
                  [attr.aria-label]="
                    'Remove ' + itemLabel + ' ' + itemName(field.model)
                  "
                  (click)="confirmRemove($index)"
                >
                  <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
                    <path
                      d="M2.5 4.5h11M6.5 4.5V3h3v1.5M4 4.5l.7 8.5h6.6l.7-8.5M6.7 7v4M9.3 7v4"
                    />
                  </svg>
                </button>
              </div>
            } @else {
              <div
                class="item"
                [attr.data-item-id]="field.model.id"
                [class.item--expanded]="!dialog && field.model.expanded"
                [class.item--invalid]="problems.length"
                [class.item--off]="isOff(field.model)"
                [class.item--filtered]="!shows(field.model)"
                cdkDrag
              >
                <div
                  class="item_header"
                  role="button"
                  tabindex="0"
                  [attr.aria-expanded]="dialog ? null : !!field.model.expanded"
                  [attr.aria-label]="
                    itemLabel +
                    ' ' +
                    ($index + 1) +
                    ': ' +
                    itemName(field.model)
                  "
                  [attr.aria-keyshortcuts]="'Enter Alt+ArrowUp Alt+ArrowDown'"
                  (click)="
                    dialog ? openItem(field.model.id) : toggleExpanded($index)
                  "
                  (keydown)="onHeaderKey($event, $index, field.model.id)"
                >
                  <!-- The click only keeps the item from opening (Alt+↑ / ↓ on
                       the header moves it from the keyboard). -->
                  <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -->
                  <span
                    class="drag-handle"
                    cdkDragHandle
                    title="drag (or Alt+↑ / Alt+↓) to reorder"
                    (click)="$event.stopPropagation()"
                    ><svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
                      <g class="dots">
                        <circle cx="6" cy="4" r="1.2" />
                        <circle cx="10" cy="4" r="1.2" />
                        <circle cx="6" cy="8" r="1.2" />
                        <circle cx="10" cy="8" r="1.2" />
                        <circle cx="6" cy="12" r="1.2" />
                        <circle cx="10" cy="12" r="1.2" />
                      </g></svg
                  ></span>
                  @if (!dialog) {
                    <span class="chevron" [class.open]="field.model.expanded"
                      ><svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
                        <path d="M6 3.5 10.5 8 6 12.5" /></svg
                    ></span>
                  }
                  <span class="item_index">{{
                    itemPrefix(field.model) || $index + 1
                  }}</span>
                  <span
                    class="item_name"
                    [class.item_name--auto]="!field.model?.name && describeItem"
                    [title]="ownName(field.model)"
                    >{{ ownName(field.model) }}</span
                  >
                  @if (itemType(field.model); as type) {
                    <span class="item_type">{{ type }}</span>
                  }
                  @if (itemTag(field.model); as tag) {
                    <span class="item_type item_tag">{{ tag }}</span>
                  }
                  @if (problems.length) {
                    <span
                      class="issue-chip"
                      role="img"
                      [attr.aria-label]="
                        'Needs attention: ' + problems.join(', ')
                      "
                      [title]="'Needs attention: ' + problems.join(', ')"
                      >⚠ {{ problems.length }}</span
                    >
                  }
                  @for (action of itemActions; track action.title) {
                    @if (
                      !action.shown || action.shown(field.model, this.field)
                    ) {
                      <button
                        class="btn btn-sm item-action-button"
                        type="button"
                        [title]="action.title"
                        [attr.aria-label]="
                          action.title + ': ' + itemName(field.model)
                        "
                        (click)="
                          $event.stopPropagation();
                          runItemAction(action, field.model)
                        "
                      >
                        <svg
                          class="icon"
                          viewBox="0 0 16 16"
                          aria-hidden="true"
                        >
                          <path [attr.d]="action.icon" />
                        </svg>
                      </button>
                    }
                  }
                  @if (dialog) {
                    <button
                      class="btn btn-sm item-action-button"
                      type="button"
                      [title]="'Edit ' + itemLabel"
                      [attr.aria-label]="
                        'Edit ' + itemLabel + ' ' + itemName(field.model)
                      "
                      (click)="
                        $event.stopPropagation(); openItem(field.model.id)
                      "
                    >
                      <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
                        <path d="M10.5 3 13 5.5 5.5 13H3v-2.5zM9 4.5 11.5 7" />
                      </svg>
                    </button>
                  }
                  @if (clonable) {
                    <button
                      class="btn btn-sm item-action-button"
                      type="button"
                      [title]="'Clone ' + itemLabel"
                      [attr.aria-label]="
                        'Clone ' + itemLabel + ' ' + itemName(field.model)
                      "
                      (click)="$event.stopPropagation(); cloneItem($index)"
                    >
                      <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
                        <path d="M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3" />
                      </svg>
                    </button>
                  }
                  @if (toggle; as t) {
                    <button
                      class="btn btn-sm toggle-button"
                      type="button"
                      [class.off]="isOff(field.model)"
                      [attr.aria-pressed]="!isOff(field.model)"
                      [title]="isOff(field.model) ? t.offTitle : t.onTitle"
                      [attr.aria-label]="
                        (isOff(field.model) ? t.offTitle : t.onTitle) +
                        ': ' +
                        itemName(field.model)
                      "
                      (click)="$event.stopPropagation(); toggleFlag($index)"
                    >
                      @if (t.icon === 'eye') {
                        <svg
                          class="icon"
                          viewBox="0 0 16 16"
                          aria-hidden="true"
                        >
                          <path
                            d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"
                          />
                          <circle cx="8" cy="8" r="2" />
                          @if (isOff(field.model)) {
                            <path d="M2.5 13.5l11-11" />
                          }
                        </svg>
                      } @else {
                        <svg
                          class="icon switch"
                          viewBox="0 0 20 16"
                          aria-hidden="true"
                        >
                          <rect x="1.5" y="4" width="17" height="8" rx="4" />
                          <circle
                            class="knob"
                            [attr.cx]="isOff(field.model) ? 5.5 : 14.5"
                            cy="8"
                            r="2.6"
                          />
                        </svg>
                      }
                    </button>
                  }
                  @if (field.props?.['removable'] !== false) {
                    <button
                      class="btn btn-sm remove-button"
                      type="button"
                      [title]="'Remove ' + itemLabel"
                      [attr.aria-label]="
                        'Remove ' + itemLabel + ' ' + itemName(field.model)
                      "
                      (click)="$event.stopPropagation(); confirmRemove($index)"
                    >
                      <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
                        <path
                          d="M2.5 4.5h11M6.5 4.5V3h3v1.5M4 4.5l.7 8.5h6.6l.7-8.5M6.7 7v4M9.3 7v4"
                        />
                      </svg>
                    </button>
                  }
                </div>

                <div
                  class="item_body"
                  [class.visible]="!dialog && field.model.expanded"
                >
                  <formly-field [field]="field"></formly-field>
                </div>
              </div>
            }
          } @empty {
            <div class="list_empty">
              No {{ props.label }} yet — use “Add {{ itemLabel }}” above.
            </div>
          }
        </div>
      </div>
    }

    <ng-template #itemDialog let-modal>
      @if (draft; as draft) {
        @let item = draftItem;
        <div class="modal-header">
          <h2
            class="item-dialog_title"
            id="item-dialog-title"
            [style.--accent-base]="props['accent']"
          >
            @if (itemPrefix(item); as prefix) {
              <span class="item_index">{{ prefix }}</span>
            }
            <span
              class="item_name"
              [class.item_name--auto]="!item?.name && describeItem"
              >{{ ownName(item) }}</span
            >
          </h2>
          <button
            type="button"
            class="btn-close"
            aria-label="Cancel"
            title="Cancel"
            (click)="modal.dismiss()"
          ></button>
        </div>
        <div class="modal-body">
          <div class="item-dialog" [style.--accent-base]="props['accent']">
            @if (dialogAside; as aside) {
              <div class="item-dialog_aside">
                <ng-container
                  *ngComponentOutlet="aside; inputs: { item: resolved(item) }"
                />
              </div>
            }
            <div class="item-dialog_form">
              <formly-form
                [form]="draft.form"
                [fields]="draft.fields"
                [model]="draft.model"
                [options]="draft.options"
              ></formly-form>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button
            type="button"
            class="btn btn-outline-secondary btn-sm"
            (click)="modal.dismiss()"
          >
            Cancel
          </button>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            (click)="modal.close(true)"
          >
            Save
          </button>
        </div>
      }
    </ng-template>
  `,
})
export class ArrayTypeComponent
  extends FieldArrayType
  implements OnInit, AfterViewInit, OnDestroy
{
  private modals = inject(NgbModal);
  private injector = inject(Injector);
  private changes = inject(ChangeDetectorRef);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private commands = inject(ProjectCommands);
  /** Following the collapsed sections, opened from elsewhere too. */
  private collapsedSync?: Subscription;
  collapsed = false;

  @ViewChild('header')
  private header?: ElementRef<HTMLElement>;
  private headerObservers: Array<ResizeObserver | MutationObserver> = [];

  @ViewChild('itemDialog', { static: true })
  private itemDialog!: TemplateRef<unknown>;
  private dialogRef?: NgbModalRef;
  /**
   * What the dialog edits (`props.itemDialog`): a form of its own over a
   * copy of the list, showing one item of it (`props.only`). The project
   * only hears of it on Save.
   */
  draft: {
    id: string;
    /** Not in the list yet: where Save puts it (at the end when not set). */
    added?: { at?: number };
    form: FormGroup;
    fields: FormlyFieldConfig[];
    model: any;
    options: FormlyFormOptions;
  } | null = null;
  /** What the dialog shows beside the item's fields, once it's loaded. */
  dialogAside: Type<unknown> | null = null;

  /** `props.itemDialog`: items are edited in a dialog, not in the list. */
  get dialog(): ItemDialog | undefined {
    return this.props['itemDialog'];
  }

  /**
   * `props.only`: this list is a dialog's draft, and shows nothing but the
   * fields of the item with this id.
   */
  get only(): string | undefined {
    return this.props['only'];
  }

  get onlyField(): FormlyFieldConfig | undefined {
    return this.field.fieldGroup?.find((f) => f.model?.id === this.only);
  }

  /** The item as it is in the dialog. */
  get draftItem(): any {
    const draft = this.draft;
    return draft?.model[this.listKey]?.find(
      (item: any) => item?.id === draft.id,
    );
  }

  /** The item with its expressions worked out. */
  resolved(model: any) {
    return resolvedItem(this.field, model);
  }

  /**
   * Open an item in the dialog: the one with this id, or a new one
   * (`added`: the item, and where Save puts it). The dialog edits a copy —
   * the list's own fields, built again over a copy of the project with a
   * copy of the list, so what they look up (the other items, variables) is
   * there —; Save puts the item in the list, anything else (Cancel, Esc)
   * leaves the list as it is. For a list at the top of the model.
   */
  async openItem(id: string, added?: { item: object; at?: number }) {
    const dialog = this.dialog;
    if (!dialog || !id || this.dialogRef) {
      return;
    }
    const items: any[] = structuredClone(this.model ?? []);
    if (added) {
      items.splice(added.at ?? items.length, 0, added.item);
    }
    const config = pristine(this.field);
    const draft: NonNullable<ArrayTypeComponent['draft']> = {
      id,
      added: added && { at: added.at },
      form: new FormGroup({}),
      fields: [
        {
          ...config,
          props: { ...config.props, itemDialog: undefined, only: id },
        },
      ],
      model: { ...(rootModel(this.field) ?? {}), [this.listKey]: items },
      options: { formState: this.options?.formState ?? {} },
    };
    const ref = this.modals.open(this.itemDialog, {
      size: dialog.aside ? 'lg' : undefined,
      centered: true,
      scrollable: true,
      // A click beside the dialog doesn't throw the edits away, and Esc or
      // Cancel ask first when there are some.
      backdrop: 'static',
      beforeDismiss: () =>
        !draft.form.dirty ||
        this.commands.confirm(
          'Discard your changes?',
          `What you changed in this ${this.itemLabel} isn’t saved.`,
          'Discard',
        ),
      windowClass: 'editor-dialog',
      ariaLabelledBy: 'item-dialog-title',
    });
    this.dialogRef = ref;
    this.draft = draft;
    // (Reached after an await when adding: not from an event of its own.)
    this.changes.markForCheck();
    const closed = (saved: boolean) => {
      if (this.dialogRef === ref) {
        this.dialogRef = undefined;
        this.draft = null;
        this.changes.markForCheck();
      }
      if (saved) {
        this.applyDraft(draft);
      }
    };
    ref.result.then(
      (saved) => closed(saved === true),
      () => closed(false),
    );
    if (dialog.aside && !this.dialogAside) {
      this.dialogAside = await dialog.aside();
      this.changes.markForCheck();
    }
  }

  /** Put the dialog's item in the list: in place of the one it edited. */
  private applyDraft(draft: NonNullable<ArrayTypeComponent['draft']>) {
    const edited = draft.model[this.listKey]?.find(
      (item: any) => item?.id === draft.id,
    );
    if (!edited) {
      return;
    }
    const item = structuredClone(edited);
    const count = this.model?.length ?? 0;
    if (draft.added) {
      this.add(Math.min(draft.added.at ?? count, count), item);
      return;
    }
    // Find it again: the list may have changed while the dialog was open
    // (gone: nothing to save to).
    const index = (this.model ?? []).findIndex(
      (other: any) => other?.id === draft.id,
    );
    if (
      index === -1 ||
      JSON.stringify(this.model[index]) === JSON.stringify(item)
    ) {
      return;
    }
    // Formly has no "replace": as in drop(), the item is made again from
    // its model (same id, so its pipelines are reused).
    this.remove(index, { markAsDirty: false });
    this.add(index, item);
  }

  private get listKey() {
    return String(this.field.key);
  }

  get itemLabel(): string {
    return this.props['itemLabel'] ?? 'item';
  }

  get headerActions(): HeaderAction[] {
    return this.props['headerActions'] ?? [];
  }

  runAction(action: HeaderAction) {
    action.run({
      injector: this.injector,
      field: this.field,
      items: this.model ?? [],
      add: async (item) => {
        this.collapsed = this.foldable ? false : this.collapsed;
        const id = await generateId();
        this.add(undefined, { ...item, id, expanded: false });
      },
      replace: async (items) => {
        const ids = await Promise.all(items.map(() => generateId()));
        for (let i = (this.model?.length ?? 0) - 1; i >= 0; i--) {
          this.remove(i, { markAsDirty: false });
        }
        items.forEach((item, i) =>
          this.add(
            undefined,
            this.inline
              ? { ...item, id: ids[i] }
              : { ...item, id: ids[i], expanded: false },
            { markAsDirty: false },
          ),
        );
        this.formControl.markAsDirty();
      },
    });
  }

  get itemActions(): ItemAction[] {
    return this.props['itemActions'] ?? [];
  }

  runItemAction(action: ItemAction, item: any) {
    action.run({
      injector: this.injector,
      field: this.field,
      item,
      name: this.itemName(item),
    });
  }

  /** `props.collapsible`: a section of the editor, its state remembered. */
  get collapsible() {
    return this.props['collapsible'] === true;
  }

  /**
   * Whether the header folds the items away: sections, and lists inside an
   * item with `props.foldable` (a shape's points), open at first and not
   * remembered.
   */
  get foldable() {
    return this.collapsible || this.props['foldable'] === true;
  }

  /** `props.inline`: items are edited in place, one row each (variables). */
  get inline() {
    return this.props['inline'] === true;
  }

  get isValid() {
    return this.field.fieldGroup?.every((v) => v.formControl?.valid);
  }

  get invalidCount(): number {
    return (this.field.fieldGroup ?? []).filter((f) => f.formControl?.invalid)
      .length;
  }

  /**
   * Labels of the visible fields in an item that need fixing. A nested list
   * with problems is reported by its own label ("transforms").
   */
  issues(item: FormlyFieldConfig): string[] {
    const found: string[] = [];
    const walk = (field: FormlyFieldConfig) => {
      if (field.hide) {
        return;
      }
      if (field !== item && field.type === 'repeat') {
        if (field.formControl?.invalid) {
          found.push(String(field.props?.label ?? field.key));
        }
        return;
      }
      if (field.fieldGroup?.length) {
        field.fieldGroup.forEach(walk);
      } else if (field.formControl?.invalid && field.props?.label) {
        found.push(field.props.label);
      }
    };
    walk(item);
    return found;
  }

  ngAfterViewInit() {
    // Refit when the header is resized or its contents change (the item
    // count or the "to fix" chip).
    const header = this.header?.nativeElement;
    if (!header) {
      return;
    }
    const fit = () => this.fitHeader();
    const resize = new ResizeObserver(fit);
    resize.observe(header);
    const mutation = new MutationObserver(fit);
    mutation.observe(header, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    this.headerObservers = [resize, mutation];
    fit();
  }

  ngOnDestroy() {
    this.dialogRef?.dismiss();
    this.headerObservers.forEach((o) => o.disconnect());
    this.collapsedSync?.unsubscribe();
  }

  /**
   * Use the least compact header layout in which the title still fits:
   * full labels, then no "Clear" label, then icon-only buttons.
   */
  private fitHeader() {
    const header = this.header?.nativeElement;
    if (!header) {
      return;
    }
    const title = header.querySelector<HTMLElement>('.list_title');
    for (const level of ['0', '1', '2']) {
      header.dataset['compact'] = level;
      if (!title || title.scrollWidth <= title.clientWidth) {
        break;
      }
    }
  }

  ngOnInit() {
    if (this.collapsible) {
      this.collapsed = readCollapsedSections().includes(this.storageKey);
      // The preview opens the shapes when a shape is clicked there.
      this.collapsedSync = collapsedSections$.subscribe((keys) => {
        const collapsed = keys.includes(this.storageKey);
        if (collapsed !== this.collapsed) {
          this.collapsed = collapsed;
          this.changes.markForCheck();
        }
      });
    }
  }

  /**
   * Optional `props.describeItem(model, field)` names items that have no name;
   * `field` is this list's field, for looking up the rest of the model.
   */
  get describeItem():
    ((model: any, field: FormlyFieldConfig) => string) | undefined {
    return this.props['describeItem'];
  }

  /**
   * Optional `props.itemPrefix(model, field)`: shown in the item's badge
   * instead of its place in the list (a tool's index, "T2"), and before its
   * name where it's mentioned (dialogs).
   */
  itemPrefix(model: any): string {
    return (
      this.props['itemPrefix']?.(
        resolvedItem(this.field, model, true),
        this.field,
      ) ?? ''
    );
  }

  /**
   * Optional `props.itemTag(model, field)`: a short note in the item's
   * header, after its type (an operation's "A90"), or null.
   */
  itemTag(model: any): string | null {
    return (
      this.props['itemTag']?.(
        resolvedItem(this.field, model, true),
        this.field,
      ) ?? null
    );
  }

  /** The item's name, with its prefix. */
  itemName(model: any): string {
    const prefix = this.itemPrefix(model);
    const name = this.ownName(model);
    return prefix ? `${prefix} ${name}` : name;
  }

  /** The item's name, without its prefix. */
  ownName(model: any): string {
    return (
      model?.name ||
      this.describeItem?.(resolvedItem(this.field, model, true), this.field) ||
      model?.type ||
      'unnamed'
    );
  }

  itemType(model: any): string | null {
    const type = model?.type ?? model?.bitType;
    // Unnamed items already show their type (or a description) as the name.
    if (!model?.name && this.describeItem) {
      return null;
    }
    return type && type !== this.ownName(model) ? type : null;
  }

  /** Enter or Space on the header itself (not one of its buttons). */
  onToggleKey(event: Event) {
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    this.toggleCollapsed();
  }

  toggleCollapsed() {
    this.collapsed = !this.collapsed;
    if (!this.collapsible) return;
    const others = readCollapsedSections().filter((k) => k !== this.storageKey);
    writeCollapsedSections(
      this.collapsed ? [...others, this.storageKey] : others,
    );
  }

  async addNewItem() {
    this.collapseAllItems();
    this.collapsed = this.foldable ? false : this.collapsed;
    const id = await generateId();
    if (this.dialog) {
      // In the list once its dialog is saved.
      this.openItem(id, { item: { id, expanded: false } });
      return;
    }
    this.add(undefined, this.inline ? { id } : { id, expanded: true });
  }

  /** `props.clonable`: each item's header has a button that copies it. */
  get clonable() {
    return this.props['clonable'] === true;
  }

  /**
   * Put a copy of the item right after it, opened for editing. The copy and
   * the items of its nested lists (transforms, points, …) get new ids, so
   * they're new pipelines rather than ones shared with the original; what
   * it refers to (`shapeId`, `toolId`, …) stays as is.
   */
  async cloneItem(index: number) {
    const original = this.model?.[index];
    if (!original) {
      return;
    }
    const copy = await withNewIds(structuredClone(original));
    if (original.name) {
      copy.name = `${original.name} copy`;
    }
    // Find it again: generating ids is asynchronous.
    const current = (this.model ?? []).indexOf(original);
    const at = (current === -1 ? index : current) + 1;
    if (this.dialog) {
      this.openItem(copy.id, { item: { ...copy, expanded: false }, at });
      return;
    }
    this.collapseAllItems();
    this.add(at, { ...copy, expanded: true });
  }

  /** Ask before removing, mentioning anything that refers to the item. */
  async confirmRemove(index: number) {
    const model = this.field.fieldGroup?.[index]?.model;
    const ref = this.modals.open(ConfirmDialogComponent, {
      size: 'sm',
      centered: true,
      ariaLabelledBy: 'confirm-title',
    });
    Object.assign(ref.componentInstance, {
      title: `Delete ${this.itemLabel}?`,
      message: `“${this.itemName(model)}” will be removed.`,
      details: this.usages([model?.id]),
      confirmLabel: `Delete ${this.itemLabel}`,
    });

    const confirmed = await ref.result.catch(() => false);
    if (!confirmed) {
      return;
    }
    // Find it again: the list may have changed while the dialog was open.
    const current = (this.model ?? []).findIndex(
      (item: any) => item === model || (model?.id && item?.id === model.id),
    );
    if (current !== -1) {
      this.remove(current);
    }
  }

  /**
   * What refers to any of `ids` elsewhere in the model, e.g. "2 operations
   * use it". References are fields named like `toolId`, `shapeId`, ….
   * Items being removed themselves don't count. Nested lists are looked
   * into too (a boolean's shapes).
   */
  private usages(ids: string[], pronoun = 'it'): string[] {
    const removed = new Set(ids.filter(Boolean));
    if (!removed.size) {
      return [];
    }
    const root = rootModel(this.field) ?? {};
    const sections: Array<[string, string, string]> = [
      ['shapes', 'shape', 'shapes'],
      ['tools', 'tool', 'tools'],
      ['operations', 'operation', 'operations'],
    ];
    return sections.flatMap(([key, singular, plural]) => {
      const count = (root[key] ?? []).filter(
        (item: any) => !removed.has(item?.id) && refersTo(item, removed),
      ).length;
      return count
        ? [
            `${count} ${count === 1 ? singular : plural} ${
              count === 1 ? 'uses' : 'use'
            } ${pronoun} and will need updating`,
          ]
        : [];
    });
  }

  /** Ask, then remove every item in this list. */
  async confirmClear() {
    const items: any[] = this.model ?? [];
    if (!items.length) {
      return;
    }
    const noun = items.length === 1 ? this.itemLabel : this.props.label;
    const ref = this.modals.open(ConfirmDialogComponent, {
      size: 'sm',
      centered: true,
      ariaLabelledBy: 'confirm-title',
    });
    Object.assign(ref.componentInstance, {
      title: `Clear all ${this.props.label}?`,
      message:
        items.length === 1
          ? `“${this.itemName(items[0])}” will be removed.`
          : `All ${items.length} ${noun} will be removed.`,
      details: this.usages(
        items.map((item) => item?.id),
        items.length === 1 ? 'it' : 'them',
      ),
      confirmLabel: 'Clear all',
    });

    if (!(await ref.result.catch(() => false))) {
      return;
    }
    for (let i = (this.model?.length ?? 0) - 1; i >= 0; i--) {
      this.remove(i, { markAsDirty: false });
    }
    this.formControl.markAsDirty();
  }

  drop({ previousIndex, currentIndex }: CdkDragDrop<unknown>) {
    if (previousIndex === currentIndex) {
      return;
    }

    // Formly has no "move": rebuild the item at its new position from a copy
    // of its model. Ids are preserved, so downstream pipelines keyed by id
    // are reused rather than recomputed.
    const item = structuredClone(this.model[previousIndex]);
    this.remove(previousIndex, { markAsDirty: false });
    this.add(currentIndex, item);
  }

  /**
   * Optional `props.toggle`: a per-item on/off flag shown as a button in the
   * header (hide a shape in the preview, disable a transform or an
   * operation). The flag is true when the item is "off".
   */
  get toggle():
    | { key: string; icon: 'eye' | 'switch'; onTitle: string; offTitle: string }
    | undefined {
    return this.props['toggle'];
  }

  isOff(model: any): boolean {
    const key = this.toggle?.key;
    return !!key && !!model?.[key];
  }

  toggleFlag(index: number) {
    const key = this.toggle?.key;
    const control = key && this.formControl.controls[index]?.get(key);
    if (control) {
      control.setValue(!control.value);
    }
  }

  /** Said to screen readers after a move from the keyboard. */
  readonly announcement = signal('');

  /**
   * Keys on an item's header (focused, not one of its buttons): Enter or
   * Space opens it (as a click), Alt+↑ / Alt+↓ moves it.
   */
  onHeaderKey(event: KeyboardEvent, index: number, id: string) {
    if (event.target !== event.currentTarget) return;
    if (event.altKey) {
      this.onMoveKey(event, index);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (this.dialog) this.openItem(id);
      else this.toggleExpanded(index);
    }
  }

  /** Alt+↑ / Alt+↓ (or ↑ / ↓ on a drag handle): one place up or down. */
  onMoveKey(event: KeyboardEvent, index: number) {
    const onHandle = (event.currentTarget as HTMLElement).classList.contains(
      'drag-handle',
    );
    if (!event.altKey && !onHandle) return;
    const by = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (!by) return;
    event.preventDefault();
    event.stopPropagation();
    if (this.filtering) {
      // Its neighbours may be hidden: moving it past them would surprise.
      this.announcement.set('Clear the filter to reorder');
      return;
    }
    const to = index + by;
    if (to < 0 || to >= this.model.length) return;
    const name = this.itemName(this.model[index]);
    this.drop({
      previousIndex: index,
      currentIndex: to,
    } as CdkDragDrop<unknown>);
    this.announcement.set(
      `${this.itemLabel} ${name} moved to ${to + 1} of ${this.model.length}`,
    );
    // Keep the focus on what was moved, in its new place.
    const selector = onHandle ? '.drag-handle' : '.item_header';
    setTimeout(() => {
      // This list's own (the first; nested lists are inside its items).
      const list = this.host.nativeElement.querySelector('.list_items');
      const items = list?.querySelectorAll(':scope > .item') ?? [];
      (items[to]?.querySelector(selector) as HTMLElement | null)?.focus();
    });
  }

  toggleExpanded(index: number) {
    this.collapseAllItems(index);
    const expandedControl = this.formControl.controls[index]?.get('expanded');
    expandedControl?.setValue(!expandedControl.value);
  }

  /** The open item's place, or -1 (items open one at a time). */
  get openIndex(): number {
    if (this.dialog || this.inline) return -1;
    return (this.model ?? []).findIndex((item: any) => item?.expanded);
  }

  closeOpenItem() {
    this.collapseAllItems();
  }

  /** What the filter box holds (`filterable` lists). */
  filterText = '';

  /**
   * A section of the editor long enough to look things up in, or one being
   * filtered (so the box doesn't go while what it hides is removed).
   */
  get filterable(): boolean {
    return (
      this.collapsible &&
      ((this.field.fieldGroup?.length ?? 0) >= FILTER_FROM || this.filtering)
    );
  }

  get filtering(): boolean {
    return this.filterText.trim() !== '';
  }

  /**
   * Whether the item shows: it matches every word of the filter in its
   * name, badge, type or tag. An open item always shows (one picked in
   * the preview, a new one).
   */
  shows(model: any): boolean {
    if (!this.filtering || model?.expanded) return true;
    const text = [
      this.ownName(model),
      this.itemPrefix(model),
      model?.type ?? model?.bitType,
      this.itemTag(model),
    ]
      .filter((part) => typeof part === 'string')
      .join(' ')
      .toLowerCase();
    return this.filterText
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .every((word) => text.includes(word));
  }

  get shownCount(): number {
    return (this.model ?? []).filter((item: any) => this.shows(item)).length;
  }

  clearFilter(event: Event) {
    if (!this.filtering) return;
    event.stopPropagation();
    this.filterText = '';
  }

  private get storageKey() {
    return String(this.field.key);
  }

  private collapseAllItems(except?: number) {
    for (let i = 0; i < this.formControl.controls.length; i++) {
      if (i === except) continue;
      this.formControl.controls[i].get('expanded')?.setValue(false);
    }
  }
}

/**
 * `item` (a list item: an object with an `id`) with a new id, and the same
 * for the items of the lists inside it. Other objects keep their `id`: it
 * isn't an item's (a text shape's font's is the font's Fontsource id).
 */
export async function withNewIds(item: any, isItem = true): Promise<any> {
  if (Array.isArray(item)) {
    return Promise.all(item.map((value) => withNewIds(value)));
  }
  if (!item || typeof item !== 'object') {
    return item;
  }
  const entries = await Promise.all(
    Object.entries(item).map(async ([key, value]) => [
      key,
      isItem && key === 'id' && typeof value === 'string'
        ? await generateId()
        : await withNewIds(value, false),
    ]),
  );
  return Object.fromEntries(entries);
}

/** Whether `item` has a field named like `shapeId` holding one of `ids`. */
function refersTo(item: unknown, ids: Set<string>): boolean {
  if (Array.isArray(item)) {
    return item.some((v) => refersTo(v, ids));
  }
  if (!item || typeof item !== 'object') {
    return false;
  }
  return Object.entries(item).some(([field, value]) =>
    field.endsWith('Id')
      ? ids.has(value as string)
      : typeof value === 'object' && refersTo(value, ids),
  );
}
