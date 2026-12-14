import type { TemplateFile, TemplateFolder } from "../types";

/**
 * File name with extension, e.g. "index.ts" or "Dockerfile".
 */
export function getFileName(file: Pick<TemplateFile, "filename" | "fileExtension">): string {
  const extension = file.fileExtension?.trim();
  return extension ? `${file.filename}.${extension}` : file.filename;
}

/**
 * Join path segments, ignoring empty ones and stray slashes.
 */
export function joinPath(...parts: string[]): string {
  return parts
    .flatMap((part) => part.split("/"))
    .filter(Boolean)
    .join("/");
}

/**
 * The file's path relative to the project root, e.g. "src/app/page.tsx".
 * This is also the file's ID in the editor: two files can share a name, but
 * never a path.
 */
export function getFilePath(
  file: Pick<TemplateFile, "filename" | "fileExtension">,
  parentPath: string
): string {
  return joinPath(parentPath, getFileName(file));
}

/**
 * Find the folder at `folderPath` (relative to the root). Returns null if any
 * segment doesn't exist.
 */
export function findFolder(
  root: TemplateFolder,
  folderPath: string
): TemplateFolder | null {
  let current: TemplateFolder = root;
  for (const part of folderPath.split("/").filter(Boolean)) {
    const next = current.items.find(
      (item): item is TemplateFolder =>
        "folderName" in item && item.folderName === part
    );
    if (!next) return null;
    current = next;
  }
  return current;
}

/**
 * Find the file at `filePath` (relative to the root).
 */
export function findFileByPath(
  root: TemplateFolder,
  filePath: string
): TemplateFile | null {
  const parts = filePath.split("/").filter(Boolean);
  const name = parts.pop();
  if (!name) return null;
  const folder = findFolder(root, parts.join("/"));
  if (!folder) return null;
  return (
    folder.items.find(
      (item): item is TemplateFile =>
        "filename" in item && getFileName(item) === name
    ) ?? null
  );
}

/**
 * Whether `folder` already has a direct child with this name (file or folder).
 */
export function hasChildNamed(folder: TemplateFolder, name: string): boolean {
  return folder.items.some((item) =>
    "folderName" in item ? item.folderName === name : getFileName(item) === name
  );
}
