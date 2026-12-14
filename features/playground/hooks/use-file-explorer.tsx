import { create } from "zustand";
import type { WebContainer } from "@webcontainer/api";

import { toast } from "sonner";
import { TemplateFile, TemplateFolder, OpenFile } from "../types";
import {
  findFolder,
  getFileName,
  getFilePath,
  hasChildNamed,
  joinPath,
} from "../libs";
import { loggers } from "@/lib/logger";

const log = loggers.fileExplorer;

/**
 * Open files are keyed by their path relative to the project root
 * (e.g. "src/app/page.tsx"), so files with the same name in different
 * folders never collide.
 */
interface FileExplorerState {
  playgroundId: string;
  templateData: TemplateFolder | null;
  openFiles: OpenFile[];
  activeFileId: string | null;
  editorContent: string;
  saveTemplateData: ((data: TemplateFolder) => Promise<void>) | null;

  // Actions
  setPlaygroundId: (id: string) => void;
  setTemplateData: (data: TemplateFolder | null) => void;
  setEditorContent: (content: string) => void;
  setOpenFiles: (files: OpenFile[]) => void;
  setActiveFileId: (fileId: string | null) => void;
  setSaveTemplateData: (fn: (data: TemplateFolder) => Promise<void>) => void;
  openFile: (file: TemplateFile, parentPath: string) => void;
  closeFile: (fileId: string) => void;
  closeAllFiles: () => void;
  handleAddFile: (
    newFile: TemplateFile,
    parentPath: string,
    writeFileSync: (filePath: string, content: string) => Promise<void>
  ) => Promise<void>;
  handleAddFolder: (
    newFolder: TemplateFolder,
    parentPath: string,
    instance: WebContainer | null
  ) => Promise<void>;
  handleDeleteFile: (
    file: TemplateFile,
    parentPath: string,
    instance: WebContainer | null
  ) => Promise<void>;
  handleDeleteFolder: (
    folder: TemplateFolder,
    parentPath: string,
    instance: WebContainer | null
  ) => Promise<void>;
  handleRenameFile: (
    file: TemplateFile,
    newFilename: string,
    newExtension: string,
    parentPath: string,
    instance: WebContainer | null
  ) => Promise<void>;
  handleRenameFolder: (
    folder: TemplateFolder,
    newFolderName: string,
    parentPath: string,
    instance: WebContainer | null
  ) => Promise<void>;
  updateFileContent: (fileId: string, content: string) => void;
}

const cloneTemplate = (data: TemplateFolder): TemplateFolder =>
  JSON.parse(JSON.stringify(data)) as TemplateFolder;

/** Whether `fileId` is `folderPath` itself or inside it. */
const isInFolder = (fileId: string, folderPath: string) =>
  fileId === folderPath || fileId.startsWith(`${folderPath}/`);

/**
 * Best-effort mirror of a filesystem change into the running WebContainer.
 * The saved project is the source of truth, so a failure here is logged and
 * otherwise ignored.
 */
const syncContainer = async (label: string, fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (error) {
    log.warn(`WebContainer sync failed: ${label}`, { error });
  }
};

export const useFileExplorer = create<FileExplorerState>((set, get) => ({
  templateData: null,
  playgroundId: "",
  openFiles: [] satisfies OpenFile[],
  activeFileId: null,
  editorContent: "",
  saveTemplateData: null,

  setTemplateData: (data) => set({ templateData: data }),
  setPlaygroundId(id) {
    set({ playgroundId: id });
  },
  setEditorContent: (content) => set({ editorContent: content }),
  setOpenFiles: (files) => set({ openFiles: files }),
  setActiveFileId: (fileId) => set({ activeFileId: fileId }),
  setSaveTemplateData: (fn) => set({ saveTemplateData: fn }),

  openFile: (file, parentPath) => {
    const fileId = getFilePath(file, parentPath);
    const { openFiles } = get();
    const existingFile = openFiles.find((f) => f.id === fileId);

    if (existingFile) {
      set({ activeFileId: fileId, editorContent: existingFile.content });
      return;
    }

    const newOpenFile: OpenFile = {
      ...file,
      id: fileId,
      hasUnsavedChanges: false,
      content: file.content || "",
      originalContent: file.content || "",
    };

    set((state) => ({
      openFiles: [...state.openFiles, newOpenFile],
      activeFileId: fileId,
      editorContent: file.content || "",
    }));
  },

  closeFile: (fileId) => {
    const { openFiles, activeFileId } = get();
    const newFiles = openFiles.filter((f) => f.id !== fileId);

    // If we're closing the active file, switch to another file or clear active
    let newActiveFileId = activeFileId;
    let newEditorContent = get().editorContent;

    if (activeFileId === fileId) {
      if (newFiles.length > 0) {
        const lastFile = newFiles[newFiles.length - 1];
        newActiveFileId = lastFile.id;
        newEditorContent = lastFile.content;
      } else {
        newActiveFileId = null;
        newEditorContent = "";
      }
    }

    set({
      openFiles: newFiles,
      activeFileId: newActiveFileId,
      editorContent: newEditorContent,
    });
  },

  closeAllFiles: () => {
    set({
      openFiles: [],
      activeFileId: null,
      editorContent: "",
    });
  },

  handleAddFile: async (newFile, parentPath, writeFileSync) => {
    const { templateData, saveTemplateData } = get();
    if (!templateData || !saveTemplateData) return;

    const fileName = getFileName(newFile);

    try {
      const updatedTemplateData = cloneTemplate(templateData);
      const parentFolder = findFolder(updatedTemplateData, parentPath);
      if (!parentFolder) {
        toast.error(`Folder not found: ${parentPath}`);
        return;
      }
      if (hasChildNamed(parentFolder, fileName)) {
        toast.error(`"${fileName}" already exists in this folder`);
        return;
      }

      parentFolder.items.push(newFile);
      set({ templateData: updatedTemplateData });

      await saveTemplateData(updatedTemplateData);
      toast.success(`Created file: ${fileName}`);

      if (writeFileSync) {
        await syncContainer("add file", () =>
          writeFileSync(getFilePath(newFile, parentPath), newFile.content || "")
        );
      }

      get().openFile(newFile, parentPath);
    } catch (error) {
      log.error("Error adding file", { error });
      toast.error("Failed to create file");
    }
  },

  handleAddFolder: async (newFolder, parentPath, instance) => {
    const { templateData, saveTemplateData } = get();
    if (!templateData || !saveTemplateData) return;

    try {
      const updatedTemplateData = cloneTemplate(templateData);
      const parentFolder = findFolder(updatedTemplateData, parentPath);
      if (!parentFolder) {
        toast.error(`Folder not found: ${parentPath}`);
        return;
      }
      if (hasChildNamed(parentFolder, newFolder.folderName)) {
        toast.error(`"${newFolder.folderName}" already exists in this folder`);
        return;
      }

      parentFolder.items.push(newFolder);
      set({ templateData: updatedTemplateData });

      await saveTemplateData(updatedTemplateData);
      toast.success(`Created folder: ${newFolder.folderName}`);

      if (instance?.fs) {
        await syncContainer("add folder", () =>
          instance.fs.mkdir(joinPath(parentPath, newFolder.folderName), {
            recursive: true,
          })
        );
      }
    } catch (error) {
      log.error("Error adding folder", { error });
      toast.error("Failed to create folder");
    }
  },

  handleDeleteFile: async (file, parentPath, instance) => {
    const { templateData, saveTemplateData } = get();
    if (!templateData || !saveTemplateData) return;

    const fileName = getFileName(file);
    const fileId = getFilePath(file, parentPath);

    try {
      const updatedTemplateData = cloneTemplate(templateData);
      const parentFolder = findFolder(updatedTemplateData, parentPath);
      if (!parentFolder) return;

      parentFolder.items = parentFolder.items.filter(
        (item) => "folderName" in item || getFileName(item) !== fileName
      );

      get().closeFile(fileId);
      set({ templateData: updatedTemplateData });

      await saveTemplateData(updatedTemplateData);
      toast.success(`Deleted file: ${fileName}`);

      if (instance?.fs) {
        await syncContainer("delete file", () =>
          instance.fs.rm(fileId, { force: true })
        );
      }
    } catch (error) {
      log.error("Error deleting file", { error });
      toast.error("Failed to delete file");
    }
  },

  handleDeleteFolder: async (folder, parentPath, instance) => {
    const { templateData, saveTemplateData } = get();
    if (!templateData || !saveTemplateData) return;

    const folderPath = joinPath(parentPath, folder.folderName);

    try {
      const updatedTemplateData = cloneTemplate(templateData);
      const parentFolder = findFolder(updatedTemplateData, parentPath);
      if (!parentFolder) return;

      parentFolder.items = parentFolder.items.filter(
        (item) =>
          !("folderName" in item) || item.folderName !== folder.folderName
      );

      // Close every open file inside the deleted folder
      for (const openFile of get().openFiles) {
        if (isInFolder(openFile.id, folderPath)) {
          get().closeFile(openFile.id);
        }
      }

      set({ templateData: updatedTemplateData });

      await saveTemplateData(updatedTemplateData);
      toast.success(`Deleted folder: ${folder.folderName}`);

      if (instance?.fs) {
        await syncContainer("delete folder", () =>
          instance.fs.rm(folderPath, { recursive: true, force: true })
        );
      }
    } catch (error) {
      log.error("Error deleting folder", { error });
      toast.error("Failed to delete folder");
    }
  },

  handleRenameFile: async (
    file,
    newFilename,
    newExtension,
    parentPath,
    instance
  ) => {
    const { templateData, saveTemplateData } = get();
    if (!templateData || !saveTemplateData) return;

    const oldName = getFileName(file);
    const newName = getFileName({ filename: newFilename, fileExtension: newExtension });
    if (oldName === newName) return;

    const oldFileId = getFilePath(file, parentPath);
    const newFileId = joinPath(parentPath, newName);

    try {
      const updatedTemplateData = cloneTemplate(templateData);
      const parentFolder = findFolder(updatedTemplateData, parentPath);
      if (!parentFolder) return;

      if (hasChildNamed(parentFolder, newName)) {
        toast.error(`"${newName}" already exists in this folder`);
        return;
      }

      const fileIndex = parentFolder.items.findIndex(
        (item) => "filename" in item && getFileName(item) === oldName
      );
      if (fileIndex === -1) return;

      parentFolder.items[fileIndex] = {
        ...(parentFolder.items[fileIndex] as TemplateFile),
        filename: newFilename,
        fileExtension: newExtension,
      };

      const { openFiles, activeFileId } = get();
      set({
        templateData: updatedTemplateData,
        openFiles: openFiles.map((f) =>
          f.id === oldFileId
            ? { ...f, id: newFileId, filename: newFilename, fileExtension: newExtension }
            : f
        ),
        activeFileId: activeFileId === oldFileId ? newFileId : activeFileId,
      });

      await saveTemplateData(updatedTemplateData);
      toast.success(`Renamed file to: ${newName}`);

      if (instance?.fs) {
        await syncContainer("rename file", () =>
          instance.fs.rename(oldFileId, newFileId)
        );
      }
    } catch (error) {
      log.error("Error renaming file", { error });
      toast.error("Failed to rename file");
    }
  },

  handleRenameFolder: async (folder, newFolderName, parentPath, instance) => {
    const { templateData, saveTemplateData } = get();
    if (!templateData || !saveTemplateData) return;
    if (folder.folderName === newFolderName) return;

    const oldFolderPath = joinPath(parentPath, folder.folderName);
    const newFolderPath = joinPath(parentPath, newFolderName);

    try {
      const updatedTemplateData = cloneTemplate(templateData);
      const parentFolder = findFolder(updatedTemplateData, parentPath);
      if (!parentFolder) return;

      if (hasChildNamed(parentFolder, newFolderName)) {
        toast.error(`"${newFolderName}" already exists in this folder`);
        return;
      }

      const folderIndex = parentFolder.items.findIndex(
        (item) => "folderName" in item && item.folderName === folder.folderName
      );
      if (folderIndex === -1) return;

      parentFolder.items[folderIndex] = {
        ...(parentFolder.items[folderIndex] as TemplateFolder),
        folderName: newFolderName,
      };

      // Re-key open files that live inside the renamed folder
      const rekey = (id: string | null) =>
        id && isInFolder(id, oldFolderPath)
          ? newFolderPath + id.slice(oldFolderPath.length)
          : id;
      const { openFiles, activeFileId } = get();
      set({
        templateData: updatedTemplateData,
        openFiles: openFiles.map((f) => ({ ...f, id: rekey(f.id)! })),
        activeFileId: rekey(activeFileId),
      });

      await saveTemplateData(updatedTemplateData);
      toast.success(`Renamed folder to: ${newFolderName}`);

      if (instance?.fs) {
        await syncContainer("rename folder", () =>
          instance.fs.rename(oldFolderPath, newFolderPath)
        );
      }
    } catch (error) {
      log.error("Error renaming folder", { error });
      toast.error("Failed to rename folder");
    }
  },

  updateFileContent: (fileId, content) => {
    set((state) => ({
      openFiles: state.openFiles.map((file) =>
        file.id === fileId
          ? {
              ...file,
              content,
              hasUnsavedChanges: content !== file.originalContent,
            }
          : file
      ),
      editorContent:
        fileId === state.activeFileId ? content : state.editorContent,
    }));
  },
}));
