import React, { useState, useEffect } from 'react';
import { Check, FileCode, Loader2, Plus, Save, Trash2, X } from 'lucide-react';
import { useProjects } from '../hooks/useProjects';
import { ProjectFile } from '../types';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { EditorDocActions } from '../components/docs/EditorDocActions';
import { CodeMirrorEditor } from '../components/editor/CodeMirrorEditor';

export const EditorPage: React.FC = () => {
  const {
    activeProject,
    currentFiles,
    updateFile,
    addFile,
    deleteFile,
    loading: projectsLoading,
    filesLoading,
    filesError,
  } = useProjects();

  // Active open file state
  const [activeFile, setActiveFile] = useState<ProjectFile | null>(null);
  const [fileContent, setFileContent] = useState<string>('');
  const [isDirty, setIsDirty] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [savedMessage, setSavedMessage] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Initialize with the first file or maintain active file
  useEffect(() => {
    if (currentFiles.length > 0) {
      if (!activeFile || !currentFiles.some((f) => f.id === activeFile.id)) {
        setActiveFile(currentFiles[0]);
        setFileContent(currentFiles[0].content);
        setIsDirty(false);
      } else {
        // Sync any external file changes if not locally dirty
        const updated = currentFiles.find((f) => f.id === activeFile.id);
        if (updated && !isDirty && updated.content !== fileContent) {
          setFileContent(updated.content);
        }
      }
    } else {
      setActiveFile(null);
      setFileContent('');
      setIsDirty(false);
    }
  }, [currentFiles, activeFile, isDirty]);

  const handleSelectFile = (file: ProjectFile) => {
    if (isDirty) {
      if (!window.confirm('You have unsaved changes. Discard them and open another file?')) {
        return;
      }
    }
    setActiveFile(file);
    setFileContent(file.content);
    setIsDirty(false);
  };

  const handleContentChange = (newVal: string) => {
    setFileContent(newVal);
    setIsDirty(true);
  };

  const handleSave = async () => {
    if (!activeFile || !activeProject || isSaving) return;

    setIsSaving(true);
    setErrorMessage(null);
    try {
      const updated = await updateFile(activeProject.id, activeFile.id, {
        content: fileContent,
      });
      setActiveFile(updated);
      setIsDirty(false);
      setSavedMessage(true);
      setTimeout(() => setSavedMessage(false), 2500);
    } catch (err: any) {
      setErrorMessage(`The file was not saved: ${err.message || 'the server did not answer.'} Your edits are still here; save again.`);
    } finally {
      setIsSaving(false);
    }
  };

  // Keyboard shortcut Ctrl+S
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        if (isDirty) {
          handleSave();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isDirty, activeFile, activeProject, fileContent]);

  const handleCreateFile = async () => {
    if (!activeProject) return;
    const fileName = window.prompt('File name, for example index.ts or utils.py:');
    if (!fileName || !fileName.trim()) return;

    const trimmed = fileName.trim().replace(/\\/g, '/');
    const filePath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    const fileNameOnly = filePath.split('/').pop() || trimmed;
    const ext = fileNameOnly.split('.').pop() || '';
    const langMap: Record<string, string> = {
      py: 'python',
      ts: 'typescript',
      js: 'javascript',
      json: 'json',
      md: 'markdown',
      html: 'html',
      css: 'css',
    };

    try {
      setErrorMessage(null);
      const newFile = await addFile(activeProject.id, {
        name: fileNameOnly,
        path: filePath,
        content: `# ${fileNameOnly}\n\n`,
        language: langMap[ext] || 'plaintext',
        is_folder: false,
      });
      setActiveFile(newFile);
      setFileContent(newFile.content);
      setIsDirty(false);
    } catch (err: any) {
      setErrorMessage(`The file was not created: ${err.message || 'the server did not answer.'}`);
    }
  };

  const handleDeleteFile = async (fileId: string, filePath: string) => {
    if (!activeProject) return;
    if (!window.confirm(`Delete ${filePath}? This cannot be undone.`)) return;

    try {
      setErrorMessage(null);
      await deleteFile(activeProject.id, fileId);
      if (activeFile?.id === fileId) {
        setActiveFile(null);
      }
    } catch (err: any) {
      setErrorMessage(`The file was not deleted: ${err.message || 'the server did not answer.'}`);
    }
  };

  const saveState = !activeFile
    ? null
    : isDirty
      ? 'Unsaved changes'
      : savedMessage
        ? 'Saved'
        : 'No unsaved changes';

  return (
    <div className="flex h-[calc(100vh-5rem)] flex-col gap-3">
      {(errorMessage || filesError) && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-200"
        >
          <span className="min-w-0 flex-1 break-words">{errorMessage || filesError}</span>
          {errorMessage && (
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              aria-label="Dismiss this message"
              className="rounded p-0.5 text-rose-200 hover:bg-rose-500/10"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          )}
        </div>
      )}
      {/* Editor top bar: the open file, its save state and Save */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-surface-800 bg-surface-900 px-4 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <span
            id="editor-file"
            className={`min-w-0 break-all text-sm font-semibold text-white ${activeFile ? 'font-mono' : ''}`}
          >
            {activeFile ? activeFile.path : 'No file open'}
          </span>
          {activeFile && (
            <Badge variant="neutral" size="sm">
              {activeFile.language}
            </Badge>
          )}
          {saveState && (
            <span
              id="editor-save-state"
              className={`inline-flex items-center gap-1.5 text-sm ${isDirty ? 'font-medium text-amber-300' : 'text-surface-400'}`}
            >
              {savedMessage && !isDirty && <Check aria-hidden="true" className="h-4 w-4" />}
              {saveState}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          {/* Document tools (WS7 step 1b): exports of the open Markdown file and Import document. */}
          <EditorDocActions
            project={activeProject}
            file={activeFile}
            text={fileContent}
            dirty={isDirty}
            files={currentFiles}
            onCreate={addFile}
            onOpen={(file) => {
              setActiveFile(file);
              setFileContent(file.content);
              setIsDirty(false);
            }}
          />
          <span className="hidden text-sm text-surface-400 sm:inline">
            <kbd className="rounded border border-surface-700 bg-surface-800 px-1.5 py-0.5 text-surface-200">Ctrl+S</kbd> saves
          </span>
          <Button
            size="sm"
            variant={isDirty ? 'primary' : 'secondary'}
            onClick={handleSave}
            disabled={!isDirty || isSaving || !activeFile}
            aria-describedby={!activeFile ? 'editor-file' : !isDirty ? 'editor-save-state' : undefined}
            loading={isSaving}
            icon={<Save aria-hidden="true" className="h-4 w-4" />}
          >
            {isSaving ? 'Saving…' : 'Save file'}
          </Button>
        </div>
      </div>

      {/* Files on the left, the editor on the right */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-12">
        <nav aria-label="Project files" className="flex flex-col overflow-hidden rounded-lg border border-surface-800 bg-surface-900 md:col-span-3">
          <div className="flex items-center justify-between gap-2 border-b border-surface-800 px-3 py-2 text-sm">
            <span className="font-semibold text-surface-200">
              Files <span className="font-normal tabular-nums text-surface-400">({currentFiles.length})</span>
            </span>
            <button
              type="button"
              onClick={handleCreateFile}
              disabled={!activeProject}
              className="rounded p-1 text-surface-300 transition-colors hover:bg-surface-800 hover:text-white disabled:cursor-not-allowed disabled:text-surface-600"
              title={activeProject ? 'Create file' : 'Choose a project first'}
              aria-label={activeProject ? 'Create file' : 'Create file (choose a project first)'}
            >
              <Plus aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-2">
            {projectsLoading || filesLoading ? (
              <p role="status" className="flex items-center gap-2 p-3 text-sm text-surface-300">
                <Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" /> Loading files…
              </p>
            ) : currentFiles.length === 0 ? (
              <p className="p-3 text-sm text-surface-300">
                {activeProject
                  ? 'No files in this project yet. Use + to create one.'
                  : 'Choose a project in Builder Workspace or on the Projects page to see its files.'}
              </p>
            ) : (
              <ul className="space-y-0.5">
                {currentFiles.map((file) => {
                  const open = activeFile?.id === file.id;
                  return (
                    <li key={file.id} className="group flex items-center gap-1">
                      <button
                        type="button"
                        aria-current={open ? 'true' : undefined}
                        onClick={() => handleSelectFile(file)}
                        title={file.path}
                        className={`relative flex min-w-0 flex-1 items-center gap-2 rounded px-2.5 py-1.5 text-left font-mono text-sm transition-colors ${
                          open
                            ? 'bg-surface-800 font-semibold text-white before:absolute before:inset-y-1 before:left-0 before:w-[3px] before:rounded-full before:bg-current'
                            : 'text-surface-300 hover:bg-surface-800/60 hover:text-white'
                        }`}
                      >
                        <FileCode aria-hidden="true" className="h-4 w-4 shrink-0" />
                        <span className="truncate">{file.name}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteFile(file.id, file.path)}
                        className={`shrink-0 rounded p-1 text-surface-400 transition-opacity hover:text-rose-300 focus-visible:opacity-100 ${
                          open ? '' : 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'
                        }`}
                        title="Delete file"
                        aria-label={`Delete ${file.path}`}
                      >
                        <Trash2 aria-hidden="true" className="h-4 w-4" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </nav>

        <div className="flex flex-col overflow-hidden rounded-lg border border-surface-800 bg-surface-950 md:col-span-9">
          {activeFile ? (
            <div className="flex-1 overflow-hidden p-1">
              <CodeMirrorEditor
                value={fileContent}
                language={activeFile.language}
                onChange={handleContentChange}
                readOnly={false}
              />
            </div>
          ) : (
            <div className="p-6">
              <h2 className="text-base font-semibold text-white">No file open</h2>
              <p className="mt-1 max-w-prose text-sm text-surface-300">
                Choose a file on the left, or create one with the + button, to edit it here. Saved edits change the
                project’s files directly.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
