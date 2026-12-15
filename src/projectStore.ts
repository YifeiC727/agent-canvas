import * as vscode from 'vscode';
import { ProjectState } from './protocol';

const DIRECTORY = '.agent-canvas';
const FILE = 'project.json';

function emptyState(): ProjectState {
  return {
    schemaVersion: 4,
    agents: [],
    messages: [],
    tasks: [],
    artifacts: [],
    handoffs: [],
    runs: [],
    activities: [],
    updatedAt: new Date().toISOString()
  };
}

export class ProjectStore {
  private readonly encoder = new TextEncoder();
  private readonly decoder = new TextDecoder();

  private root(): vscode.Uri | undefined {
    return vscode.workspace.workspaceFolders?.[0]?.uri;
  }

  private fileUri(): vscode.Uri | undefined {
    const root = this.root();
    return root ? vscode.Uri.joinPath(root, DIRECTORY, FILE) : undefined;
  }

  async load(): Promise<ProjectState> {
    const file = this.fileUri();
    if (!file) return emptyState();

    try {
      const bytes = await vscode.workspace.fs.readFile(file);
      const raw = JSON.parse(this.decoder.decode(bytes)) as Omit<Partial<ProjectState>, 'schemaVersion'> & { schemaVersion?: number };
      if (!Array.isArray(raw.agents) || !Array.isArray(raw.messages)) {
        throw new Error('Unsupported Agent Canvas project format.');
      }
      if (raw.schemaVersion === 1) {
        return {
          schemaVersion: 4,
          agents: raw.agents,
          messages: raw.messages,
          tasks: [],
          artifacts: [],
          handoffs: [],
          runs: [],
          activities: [],
          updatedAt: raw.updatedAt ?? new Date().toISOString()
        };
      }
      if (raw.schemaVersion !== 2 && raw.schemaVersion !== 3 && raw.schemaVersion !== 4) throw new Error('Unsupported Agent Canvas project format.');
      return {
        schemaVersion: 4,
        agents: raw.agents,
        messages: raw.messages,
        tasks: raw.tasks ?? [],
        artifacts: raw.artifacts ?? [],
        handoffs: raw.handoffs ?? [],
        runs: (raw.runs ?? []).map(run => ({ ...run, runtime: run.runtime ?? 'unknown', evidence: run.evidence ?? [] })),
        activities: raw.activities ?? [],
        updatedAt: raw.updatedAt ?? new Date().toISOString()
      };
    } catch (error) {
      if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') {
        return emptyState();
      }
      throw error;
    }
  }

  async save(state: ProjectState): Promise<void> {
    const root = this.root();
    const file = this.fileUri();
    if (!root || !file) {
      throw new Error('Open a folder or workspace before using Agent Canvas.');
    }

    const directory = vscode.Uri.joinPath(root, DIRECTORY);
    await vscode.workspace.fs.createDirectory(directory);
    state.updatedAt = new Date().toISOString();
    await vscode.workspace.fs.writeFile(
      file,
      this.encoder.encode(`${JSON.stringify(state, null, 2)}\n`)
    );
  }

  async initializeMemory(): Promise<void> {
    const root = this.root();
    if (!root) throw new Error('Open a folder or workspace before initializing project memory.');
    const directory = vscode.Uri.joinPath(root, DIRECTORY);
    await vscode.workspace.fs.createDirectory(directory);
    await this.writeIfMissing(
      vscode.Uri.joinPath(directory, 'constitution.md'),
      '# Project Constitution\n\n## Goal\n\nDescribe the project outcome.\n\n## Constraints\n\n- Add project constraints here.\n\n## Shared terminology\n\n- Add definitions here.\n'
    );
    await this.writeIfMissing(
      vscode.Uri.joinPath(directory, 'decisions.md'),
      '# Decision Log\n\nRecord accepted project decisions with their evidence and date.\n'
    );
  }

  private async writeIfMissing(uri: vscode.Uri, content: string): Promise<void> {
    try {
      await vscode.workspace.fs.stat(uri);
    } catch (error) {
      if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') {
        await vscode.workspace.fs.writeFile(uri, this.encoder.encode(content));
        return;
      }
      throw error;
    }
  }
}
