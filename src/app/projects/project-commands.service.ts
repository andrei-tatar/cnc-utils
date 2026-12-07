import { inject, Injectable } from '@angular/core';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { ModelStore } from '../services/model-store.service';
import { ConfirmDialogComponent } from '../model-editor/components/confirm-dialog.component';
import { Template } from '../templates';
import { Project, sameProject } from '.';
import { ProjectNameDialogComponent } from './project-name-dialog.component';
import { ShareLinkDialogComponent } from './share-link-dialog.component';
import {
  KeptInNewProject,
  NewProjectDialogComponent,
} from './new-project-dialog.component';
import { shareLink, sharedProject, sharedProjectData } from '../share-link';
import { modelFromNcText } from '../project-file';
import { reportError } from '../pipeline/errors';

/**
 * What the toolbar does to the project, with the dialogs it takes: saving,
 * opening and deleting saved projects, and replacing the work with a new
 * or template one (asking first when something isn't saved).
 */
@Injectable({ providedIn: 'root' })
export class ProjectCommands {
  private readonly store = inject(ModelStore);
  private readonly modals = inject(NgbModal);

  /**
   * Starts an empty project, once the user confirms, keeping the tools and
   * G-code options they choose to keep (both, unless unticked).
   */
  async newProject() {
    const ref = this.modals.open(NewProjectDialogComponent, {
      size: 'sm',
      centered: true,
      ariaLabelledBy: 'new-project-title',
    });
    ref.componentInstance.lost = this.lostWork();
    const kept: KeptInNewProject | false = await ref.result.catch(() => false);
    if (kept) {
      this.store.clear(kept);
    }
  }

  /** Opens a template, asking first if there's unsaved work. */
  async openTemplate(template: Template) {
    if (
      await this.confirmReplace(
        `Open “${template.name}”?`,
        'It replaces the current project.',
        'Replace project',
      )
    ) {
      await this.attempt('Couldn’t open the template', () =>
        this.store.openTemplate(template),
      );
    }
  }

  /** Shows a link that opens a copy of the work, to send or keep. */
  async share() {
    const base = location.href.split('#')[0];
    const link = await shareLink(this.store.value, base);
    const ref = this.modals.open(ShareLinkDialogComponent, {
      centered: true,
      ariaLabelledBy: 'share-link-title',
    });
    ref.componentInstance.link = link;
    await ref.result.catch(() => {});
  }

  /**
   * Opens the project a share link brought (the page's address has it in
   * its fragment), asking first if there's unsaved work; then takes it out
   * of the address, so reloading doesn't open it again.
   */
  async openLinked() {
    const data = sharedProjectData(location.hash);
    if (!data) {
      return;
    }
    history.replaceState(null, '', location.href.split('#')[0]);
    await this.attempt('Couldn’t open the shared project', async () => {
      const model = await sharedProject(data);
      // Whether there's unsaved work is only known once that's settled.
      await this.store.ready;
      if (
        await this.confirmReplace(
          'Open the shared project?',
          'The link’s project replaces the current one.',
          'Open it',
        )
      ) {
        this.store.openShared(model);
      }
    });
  }

  /**
   * Opens the project in a .nc file dropped on the app, asking first if
   * there's unsaved work. A file without one (or with one that can't be
   * read) is reported, and nothing changes.
   */
  async openNcFile(file: File) {
    let model;
    try {
      model = await modelFromNcText(await file.text());
    } catch (error) {
      reportError(`opening “${file.name}”`, error, 'Nothing was changed.');
      return;
    }
    if (
      await this.confirmReplace(
        `Open “${file.name}”?`,
        'Its project replaces the current one.',
        'Replace project',
      )
    ) {
      this.store.openFile(model);
    }
  }

  /** Whether a dialog is open (over the project). */
  get busy(): boolean {
    return this.modals.hasOpenModals();
  }

  /** Opens a saved project, asking first if there's unsaved work. */
  async openProject(project: Project) {
    const reopening = sameProject(project, this.store.project);
    const confirmed = reopening
      ? await this.confirmReplace(
          `Revert to the saved “${project.name}”?`,
          'The project is opened again as it was last saved.',
          'Revert',
        )
      : await this.confirmReplace(
          `Open “${project.name}”?`,
          'It replaces the current project.',
          'Replace project',
        );
    if (confirmed) {
      await this.attempt('Couldn’t open the project', () =>
        this.store.openProject(project),
      );
    }
  }

  /**
   * Saves the work over the project it belongs to, or, when it isn't one
   * yet, as a new project (asking for a name).
   */
  async save() {
    if (!this.store.project) {
      return this.saveAs();
    }
    await this.attempt('Couldn’t save the project', () =>
      this.store.saveProject(),
    );
  }

  /**
   * Saves the work as a new project, under a name the user gives: in this
   * browser, or in Firebase with `cloud`.
   */
  async saveAs(cloud = false) {
    await this.store.refreshProjects();
    const current = this.store.project;
    const ref = this.modals.open(ProjectNameDialogComponent, {
      size: 'sm',
      centered: true,
      ariaLabelledBy: 'project-name-title',
    });
    const taken = cloud
      ? (this.store.cloud.projects$.value ?? [])
      : this.store.projects$.value;
    Object.assign(ref.componentInstance, {
      title: cloud
        ? 'Save project in Firebase'
        : current
          ? 'Save as new project'
          : 'Save project',
      initialName: current
        ? `${current.name} (copy)`
        : this.store.workName$.value,
      takenNames: taken.map((project) => project.name),
    });
    const name: string | false = await ref.result.catch(() => false);
    if (name !== false) {
      await this.attempt('Couldn’t save the project', () =>
        this.store.saveProject(name, cloud),
      );
    }
  }

  /** Deletes a saved project, once the user confirms. */
  async delete(project: Project) {
    const removed = project.cloud
      ? 'The project is removed from Firebase, for every browser you’re signed in from.'
      : 'The project is removed from this browser.';
    const confirmed = await this.confirm(
      `Delete “${project.name}”?`,
      sameProject(project, this.store.project)
        ? `${removed} It stays open, as unsaved work.`
        : removed,
      'Delete project',
    );
    if (confirmed) {
      await this.attempt('Couldn’t delete the project', () =>
        this.store.deleteProject(project),
      );
    }
  }

  /**
   * Copies (or moves) a project saved in this browser to Firebase, or one
   * there to this browser; asks first when it takes the place of a project
   * of its name there.
   */
  async transfer(project: Project, move: boolean) {
    const toCloud = !project.cloud;
    const where = toCloud ? 'Firebase' : 'this browser';
    if (!toCloud) {
      await this.store.refreshProjects();
    }
    const there = toCloud
      ? (this.store.cloud.projects$.value ?? [])
      : this.store.projects$.value;
    const replaced = there.find((other) => other.name === project.name);
    if (
      replaced &&
      !(await this.confirm(
        `Replace “${project.name}” in ${where}?`,
        `There’s already a project of that name in ${where}: this one takes its place.` +
          (sameProject(replaced, this.store.project) && this.store.pending
            ? ' It’s the open project: its unsaved changes stay, as changes to this one.'
            : ''),
        move ? 'Replace and move' : 'Replace',
      ))
    ) {
      return;
    }
    await this.attempt(
      `Couldn’t ${move ? 'move' : 'copy'} the project to ${where}`,
      () => this.store.transferProject(project, move),
    );
  }

  /** Signs in to Firebase (with Google), for the projects kept there. */
  async signIn() {
    await this.attempt('Couldn’t sign in', () => this.store.cloud.signIn());
  }

  /**
   * Signs out. Work that belongs to a project in Firebase stays open, as
   * unsaved work.
   */
  async signOut() {
    await this.attempt('Couldn’t sign out', () => this.store.cloud.signOut());
  }

  /**
   * Whether the work may be replaced: yes when there's nothing unsaved in
   * it, otherwise when the user confirms.
   */
  async confirmReplace(
    title: string,
    message: string,
    confirmLabel: string,
  ): Promise<boolean> {
    const lost = this.lostWork();
    return !lost || this.confirm(title, `${message} ${lost}`, confirmLabel);
  }

  /** What replacing the work loses: '' when there's nothing unsaved in it. */
  private lostWork(): string {
    if (!this.store.pending) {
      return '';
    }
    const project = this.store.project;
    return project
      ? `The unsaved changes to “${project.name}” are lost.`
      : 'To keep it, save it as a project or download its G-code first.';
  }

  confirm(
    title: string,
    message: string,
    confirmLabel: string,
    /** A choice between two ways (not deleting), and its other way. */
    question?: { cancelLabel: string },
  ): Promise<boolean> {
    const ref = this.modals.open(ConfirmDialogComponent, {
      size: 'sm',
      centered: true,
      ariaLabelledBy: 'confirm-title',
    });
    Object.assign(ref.componentInstance, {
      title,
      message,
      confirmLabel,
      ...(question && { kind: 'question', cancelLabel: question.cancelLabel }),
    });
    return ref.result.catch(() => false);
  }

  /** Runs `work`, telling of a failure (rare: no database, say). */
  private async attempt(title: string, work: () => Promise<unknown>) {
    try {
      await work();
    } catch (error) {
      console.error(`[projects] ${title}`, error);
      alert(`${title}: ${(error as Error)?.message ?? error}`);
    }
  }
}
