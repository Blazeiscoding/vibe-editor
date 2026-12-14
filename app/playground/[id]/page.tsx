/* eslint-disable @typescript-eslint/no-unused-vars */
"use client";

import React, { useRef } from "react";
import { useState, useCallback } from "react";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarTrigger } from "@/components/ui/sidebar";
import { TemplateFileTree } from "@/features/playground/components/playground-explorer";

import { useParams } from "next/navigation";
import { toast } from "sonner";
import dynamic from "next/dynamic";
import {
  FileText,
  FolderOpen,
  AlertCircle,
  Save,
  X,
  Settings,
  Home,
  Package,
  Github,
  Rocket,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import Link from "next/link";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import WebContainerPreview from "@/features/webcontainers/components/webcontainer-preview";

import { PlaygroundEditor } from "@/features/playground/components/playground-editor";
import { useFileExplorer } from "@/features/playground/hooks/use-file-explorer";
import { usePlayground } from "@/features/playground/hooks/use-playground";
import { useAISuggestions } from "@/features/playground/hooks/use-ai-suggestion";
import { useWebContainer } from "@/features/webcontainers/hooks/useWebContainer";
import { SaveUpdatedCode } from "@/features/playground/actions";
import { TemplateFile, TemplateFolder } from "@/features/playground/types";
import { findFileByPath, getFileName } from "@/features/playground/libs";
import { ConfirmationDialog } from "@/features/playground/components/dialogs/conformation-dialog";
import { LoadingStep } from "@/features/playground/components/loadingStep";
import { useSettingsQuery } from "@/hooks/queries/use-settings";
// Lazy load modals since they aren't needed on initial render
const PackageManagerModal = dynamic(
  () =>
    import("@/features/playground/components/package-manager-modal").then(
      (mod) => mod.PackageManagerModal
    ),
  {
    loading: () => null,
  }
);
const ExportGithubModal = dynamic(
  () =>
    import("@/features/playground/components/export-github-modal").then(
      (mod) => mod.ExportGithubModal
    ),
  {
    loading: () => null,
  }
);
const DeployModal = dynamic(
  () =>
    import("@/features/playground/components/deploy-modal").then(
      (mod) => mod.DeployModal
    ),
  {
    loading: () => null,
  }
);

const AUTO_SAVE_DELAY_MS = 1500;

const MainPlaygroundPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();

  // UI state
  const [confirmationDialog, setConfirmationDialog] = useState({
    isOpen: false,
    title: "",
    description: "",
    onConfirm: () => {},
    onCancel: () => {},
  });

  const [isPreviewVisible, setIsPreviewVisible] = useState(true);
  const [isPackageManagerOpen, setIsPackageManagerOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isDeployModalOpen, setIsDeployModalOpen] = useState(false);

  // Custom hooks
  const { playgroundData, templateData, isLoading, error, saveTemplateData } =
    usePlayground(id);
  const aiSuggestions = useAISuggestions();
  const {
    activeFileId,
    closeAllFiles,
    openFile,
    closeFile,
    editorContent,
    updateFileContent,
    handleAddFile,
    handleAddFolder,
    handleDeleteFile,
    handleDeleteFolder,
    handleRenameFile,
    handleRenameFolder,
    openFiles,
    setTemplateData,
    setActiveFileId,
    setPlaygroundId,
    setOpenFiles,
    setSaveTemplateData,
  } = useFileExplorer();

  const {
    serverUrl,
    isLoading: containerLoading,
    error: containerError,
    instance,
    writeFileSync,
  } = useWebContainer();

  const lastSyncedContent = useRef<Map<string, string>>(new Map());

  // Set template data when playground loads
  React.useEffect(() => {
    setPlaygroundId(id);
  }, [id, setPlaygroundId]);

  // Initialize zustand templateData from usePlayground only on first load
  React.useEffect(() => {
    if (templateData && !openFiles.length) {
      setTemplateData(templateData);
    }
  }, [templateData, setTemplateData, openFiles.length]);

  // Sync saveTemplateData to store
  React.useEffect(() => {
    if (saveTemplateData) {
      setSaveTemplateData(saveTemplateData);
    }
  }, [saveTemplateData, setSaveTemplateData]);

  // Create wrapper functions that pass saveTemplateData
  const wrappedHandleAddFile = useCallback(
    (newFile: TemplateFile, parentPath: string) => {
      return handleAddFile(newFile, parentPath, writeFileSync!);
    },
    [handleAddFile, writeFileSync]
  );

  const wrappedHandleAddFolder = useCallback(
    (newFolder: TemplateFolder, parentPath: string) => {
      return handleAddFolder(newFolder, parentPath, instance);
    },
    [handleAddFolder, instance]
  );

  const wrappedHandleDeleteFile = useCallback(
    (file: TemplateFile, parentPath: string) => {
      return handleDeleteFile(file, parentPath, instance);
    },
    [handleDeleteFile, instance]
  );

  const wrappedHandleDeleteFolder = useCallback(
    (folder: TemplateFolder, parentPath: string) => {
      return handleDeleteFolder(folder, parentPath, instance);
    },
    [handleDeleteFolder, instance]
  );

  const wrappedHandleRenameFile = useCallback(
    (
      file: TemplateFile,
      newFilename: string,
      newExtension: string,
      parentPath: string
    ) => {
      return handleRenameFile(
        file,
        newFilename,
        newExtension,
        parentPath,
        instance
      );
    },
    [handleRenameFile, instance]
  );

  const wrappedHandleRenameFolder = useCallback(
    (folder: TemplateFolder, newFolderName: string, parentPath: string) => {
      return handleRenameFolder(
        folder,
        newFolderName,
        parentPath,
        instance
      );
    },
    [handleRenameFolder, instance]
  );

  const activeFile = openFiles.find((file) => file.id === activeFileId);
  const hasUnsavedChanges = openFiles.some((file) => file.hasUnsavedChanges);

  const handleFileSelect = (file: TemplateFile, parentPath: string) => {
    openFile(file, parentPath);
  };

  // Saves run one at a time so an older save can never land after a newer one
  const saveQueue = useRef<Promise<void>>(Promise.resolve());

  /**
   * Save one or more open files in a single update, so saving several files
   * at once can't overwrite each other's changes.
   */
  const saveFilesNow = useCallback(
    async (fileIds: string[], { silent = false }: { silent?: boolean } = {}) => {
      const { openFiles: currentOpenFiles, templateData: latestTemplateData } =
        useFileExplorer.getState();
      if (!latestTemplateData) return;

      const filesToSave = currentOpenFiles.filter((f) =>
        fileIds.includes(f.id)
      );
      if (filesToSave.length === 0) return;

      // Apply every change to one copy of the project (clone for immutability)
      const updatedTemplateData = JSON.parse(
        JSON.stringify(latestTemplateData)
      ) as TemplateFolder;
      for (const file of filesToSave) {
        // An open file's ID is its path relative to the project root
        const target = findFileByPath(updatedTemplateData, file.id);
        if (!target) {
          toast.error(`Could not find file: ${file.id}`);
          return;
        }
        target.content = file.content;
      }

      const label =
        filesToSave.length === 1
          ? getFileName(filesToSave[0])
          : `${filesToSave.length} files`;

      try {
        // Persist first: the saved project is the source of truth
        await saveTemplateData(updatedTemplateData);
      } catch (error) {
        console.error("Error saving files:", error);
        toast.error(`Failed to save ${label}`);
        return;
      }

      setTemplateData(updatedTemplateData);
      if (!silent) toast.success(`Saved ${label}`);

      // Mark saved, comparing against the content we actually saved in case
      // the user kept typing while the request was in flight
      const savedContent = new Map(filesToSave.map((f) => [f.id, f.content]));
      setOpenFiles(
        useFileExplorer.getState().openFiles.map((f) => {
          const saved = savedContent.get(f.id);
          return saved === undefined
            ? f
            : {
                ...f,
                originalContent: saved,
                hasUnsavedChanges: f.content !== saved,
              };
        })
      );

      // Mirror into the running preview; it may still be booting
      if (instance) {
        try {
          for (const file of filesToSave) {
            await writeFileSync(file.id, file.content);
            lastSyncedContent.current.set(file.id, file.content);
          }
        } catch (error) {
          console.error("Error syncing files to WebContainer:", error);
          toast.warning("Saved, but the preview could not be updated");
        }
      }
    },
    [instance, writeFileSync, saveTemplateData, setTemplateData, setOpenFiles]
  );

  const saveFiles = useCallback(
    (fileIds: string[], options?: { silent?: boolean }) => {
      const next = saveQueue.current.then(() => saveFilesNow(fileIds, options));
      saveQueue.current = next.catch(() => {});
      return next;
    },
    [saveFilesNow]
  );

  const handleSave = useCallback(
    async (fileId?: string) => {
      const targetFileId = fileId || activeFileId;
      if (!targetFileId) return;
      await saveFiles([targetFileId]);
    },
    [activeFileId, saveFiles]
  );

  const handleSaveAll = useCallback(async () => {
    const unsavedIds = useFileExplorer
      .getState()
      .openFiles.filter((f) => f.hasUnsavedChanges)
      .map((f) => f.id);

    if (unsavedIds.length === 0) {
      toast.info("No unsaved changes");
      return;
    }

    await saveFiles(unsavedIds);
  }, [saveFiles]);

  // Auto-save (user setting): save edited files shortly after typing stops
  const { data: settings } = useSettingsQuery();
  const autoSaveEnabled = settings?.autoSave === true;
  React.useEffect(() => {
    if (!autoSaveEnabled) return;
    const unsavedIds = openFiles
      .filter((f) => f.hasUnsavedChanges)
      .map((f) => f.id);
    if (unsavedIds.length === 0) return;

    const timer = setTimeout(() => {
      saveFiles(unsavedIds, { silent: true });
    }, AUTO_SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [autoSaveEnabled, openFiles, saveFiles]);

  // Ctrl/Cmd+S saves the active file, Ctrl/Cmd+Shift+S saves all
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (e.shiftKey) {
          handleSaveAll();
        } else {
          handleSave();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleSave, handleSaveAll]);

  // Error state
  if (error) {
    return (
      <div className="flex flex-col items-center justify-center h-[calc(100vh-4rem)] p-4">
        <AlertCircle className="h-12 w-12 text-red-500 mb-4" />
        <h2 className="text-xl font-semibold text-red-600 mb-2">
          Something went wrong
        </h2>
        <p className="text-gray-600 mb-4">{error}</p>
        <Button onClick={() => window.location.reload()} variant="destructive">
          Try Again
        </Button>
      </div>
    );
  }

  // Loading state
  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-[calc(100vh-4rem)] p-4">
        <div className="w-full max-w-md p-6 rounded-lg shadow-sm border">
          <h2 className="text-xl font-semibold mb-6 text-center">
            Loading Playground
          </h2>
          <div className="mb-8">
            <LoadingStep
              currentStep={1}
              step={1}
              label="Loading playground data"
            />
            <LoadingStep
              currentStep={2}
              step={2}
              label="Setting up environment"
            />
            <LoadingStep currentStep={3} step={3} label="Ready to code" />
          </div>
        </div>
      </div>
    );
  }

  // No template data
  if (!templateData) {
    return (
      <div className="flex flex-col items-center justify-center h-[calc(100vh-4rem)] p-4">
        <FolderOpen className="h-12 w-12 text-amber-500 mb-4" />
        <h2 className="text-xl font-semibold text-amber-600 mb-2">
          No template data available
        </h2>
        <Button onClick={() => window.location.reload()} variant="outline">
          Reload Template
        </Button>
      </div>
    );
  }

  return (
    <TooltipProvider>
      <>
        <TemplateFileTree
          data={templateData}
          onFileSelect={handleFileSelect}
          selectedFileId={activeFileId}
          title="File Explorer"
          onAddFile={wrappedHandleAddFile}
          onAddFolder={wrappedHandleAddFolder}
          onDeleteFile={wrappedHandleDeleteFile}
          onDeleteFolder={wrappedHandleDeleteFolder}
          onRenameFile={wrappedHandleRenameFile}
          onRenameFolder={wrappedHandleRenameFolder}
        />

        <SidebarInset>
          <header className="flex h-16 shrink-0 items-center gap-2 border-b px-4">
            <SidebarTrigger className="-ml-1" />
            <Separator orientation="vertical" className="mr-2 h-4" />

            <div className="flex flex-1 items-center gap-2">
              <div className="flex flex-col flex-1">
                <h1 className="text-sm font-medium">
                  {playgroundData?.title || "Code Playground"}
                </h1>
                <p className="text-xs text-muted-foreground">
                  {openFiles.length} file(s) open
                  {hasUnsavedChanges
                    ? " • Unsaved changes"
                    : autoSaveEnabled
                      ? " • Auto-save on"
                      : ""}
                </p>
              </div>

              <div className="flex items-center gap-1">
                <Link href="/dashboard">
                  <Button size="sm" variant="secondary" className="mr-1">
                    <Home className="h-4 w-4 mr-1" /> Dashboard
                  </Button>
                </Link>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleSave()}
                      disabled={!activeFile || !activeFile.hasUnsavedChanges}
                    >
                      <Save className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Save (Ctrl+S)</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleSaveAll}
                      disabled={!hasUnsavedChanges}
                    >
                      <Save className="h-4 w-4" /> All
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Save All (Ctrl+Shift+S)</TooltipContent>
                </Tooltip>

                <Separator orientation="vertical" className="h-6" />

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setIsPackageManagerOpen(true)}
                    >
                      <Package className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Package Manager</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setIsExportModalOpen(true)}
                    >
                      <Github className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Export to GitHub</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setIsDeployModalOpen(true)}
                    >
                      <Rocket className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Deploy to Vercel</TooltipContent>
                </Tooltip>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" variant="outline">
                      <Settings className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onClick={() => setIsPreviewVisible(!isPreviewVisible)}
                    >
                      {isPreviewVisible ? "Hide" : "Show"} Preview
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={closeAllFiles}>
                      Close All Files
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </header>

          <div className="h-[calc(100vh-4rem)]">
            {openFiles.length > 0 ? (
              <div className="h-full flex flex-col">
                {/* File Tabs */}
                <div className="border-b bg-muted/30">
                  <Tabs
                    value={activeFileId || ""}
                    onValueChange={setActiveFileId}
                  >
                    <div className="flex items-center justify-between px-4 py-2">
                      <TabsList className="h-8 bg-transparent p-0">
                        {openFiles.map((file) => (
                          <TabsTrigger
                            key={file.id}
                            value={String(file.id)}
                            className="relative h-8 px-3 data-[state=active]:bg-background data-[state=active]:shadow-sm group"
                          >
                            <div className="flex items-center gap-2">
                              <FileText className="h-3 w-3" />
                              <span>
                                {file.filename}.{file.fileExtension}
                              </span>
                              {file.hasUnsavedChanges && (
                                <span className="h-2 w-2 rounded-full bg-orange-500" />
                              )}
                              <span
                                className="ml-2 h-4 w-4 hover:bg-destructive hover:text-destructive-foreground rounded-sm flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  closeFile(file.id);
                                }}
                              >
                                <X className="h-3 w-3" />
                              </span>
                            </div>
                          </TabsTrigger>
                        ))}
                      </TabsList>

                      {openFiles.length > 1 && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={closeAllFiles}
                          className="h-6 px-2 text-xs"
                        >
                          Close All
                        </Button>
                      )}
                    </div>
                  </Tabs>
                </div>

                {/* Editor and Preview */}
                <div className="flex-1">
                  <ResizablePanelGroup
                    direction="horizontal"
                    className="h-full"
                  >
                    <ResizablePanel defaultSize={isPreviewVisible ? 50 : 100}>
                      <PlaygroundEditor
                        activeFile={activeFile}
                        content={activeFile?.content || ""}
                        onContentChange={(value) =>
                          activeFileId && updateFileContent(activeFileId, value)
                        }
                        suggestion={aiSuggestions.suggestion}
                        suggestionLoading={aiSuggestions.isLoading}
                        suggestionPosition={aiSuggestions.position}
                        onAcceptSuggestion={(editor, monaco) =>
                          aiSuggestions.acceptSuggestion(editor, monaco)
                        }
                        onRejectSuggestion={(editor) =>
                          aiSuggestions.rejectSuggestion(editor)
                        }
                        onTriggerSuggestion={(type, editor) =>
                          aiSuggestions.fetchSuggestion(type, editor)
                        }
                      />
                    </ResizablePanel>

                    {isPreviewVisible && (
                      <>
                        <ResizableHandle />
                        <ResizablePanel defaultSize={50}>
                          <WebContainerPreview
                            templateData={templateData}
                            instance={instance}
                            writeFileSync={writeFileSync}
                            isLoading={containerLoading}
                            error={containerError}
                            serverUrl={serverUrl!}
                            forceResetup={false}
                          />
                        </ResizablePanel>
                      </>
                    )}
                  </ResizablePanelGroup>
                </div>
              </div>
            ) : (
              <div className="flex flex-col h-full items-center justify-center text-muted-foreground gap-4">
                <FileText className="h-16 w-16 text-gray-300" />
                <div className="text-center">
                  <p className="text-lg font-medium">No files open</p>
                  <p className="text-sm text-gray-500">
                    Select a file from the sidebar to start editing
                  </p>
                </div>
              </div>
            )}
          </div>
        </SidebarInset>

        <ConfirmationDialog
          isOpen={confirmationDialog.isOpen}
          title={confirmationDialog.title}
          description={confirmationDialog.description}
          onConfirm={confirmationDialog.onConfirm}
          onCancel={confirmationDialog.onCancel}
          setIsOpen={(open) =>
            setConfirmationDialog((prev) => ({ ...prev, isOpen: open }))
          }
        />

        {/* Package Manager Modal */}
        <PackageManagerModal
          open={isPackageManagerOpen}
          onOpenChange={setIsPackageManagerOpen}
          templateData={templateData}
          webContainerInstance={instance}
          saveTemplateData={saveTemplateData}
          onPackageInstalled={(updatedData) => {
            // Sync the file explorer with the updated template data
            setTemplateData(updatedData);
          }}
        />

        {/* Export to GitHub Modal */}
        <ExportGithubModal
          open={isExportModalOpen}
          onOpenChange={setIsExportModalOpen}
          playgroundId={id}
          playgroundTitle={playgroundData?.title || ""}
        />

        {/* Deploy to Vercel Modal */}
        <DeployModal
          open={isDeployModalOpen}
          onOpenChange={setIsDeployModalOpen}
          playgroundId={id}
          playgroundTitle={playgroundData?.title || ""}
        />
      </>
    </TooltipProvider>
  );
};

export default MainPlaygroundPage;
