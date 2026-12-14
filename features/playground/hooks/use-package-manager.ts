import { useState, useCallback, useMemo, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { WebContainer } from "@webcontainer/api";
import { TemplateFolder } from "../types";
import { findFileByPath } from "../libs";
import { useFileExplorer } from "./use-file-explorer";
import { searchNpmPackages, NpmPackage } from "@/lib/api/npm";

export interface InstalledPackage {
  name: string;
  version: string;
  isDev: boolean;
}

interface UsePackageManagerProps {
  templateData: TemplateFolder | null;
  webContainerInstance: WebContainer | null;
  saveTemplateData?: (data: TemplateFolder) => Promise<void>;
  onPackageInstalled?: (updatedTemplateData: TemplateFolder) => void;
}

// Helper to get installed packages from template data
function getInstalledPackages(templateData: TemplateFolder | null): InstalledPackage[] {
  if (!templateData) return [];

  // The project's own dependencies live in the root package.json
  const packageJsonContent = findFileByPath(templateData, "package.json")?.content;
  if (!packageJsonContent) return [];

  try {
    const parsed = JSON.parse(packageJsonContent);
    const packages: InstalledPackage[] = [];

    if (parsed.dependencies) {
      Object.entries(parsed.dependencies).forEach(([name, version]) => {
        packages.push({ name, version: version as string, isDev: false });
      });
    }

    if (parsed.devDependencies) {
      Object.entries(parsed.devDependencies).forEach(([name, version]) => {
        packages.push({ name, version: version as string, isDev: true });
      });
    }

    return packages;
  } catch {
    return [];
  }
}

export function usePackageManager({
  templateData,
  webContainerInstance,
  saveTemplateData,
  onPackageInstalled,
}: UsePackageManagerProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [installingPackage, setInstallingPackage] = useState<string | null>(null);

  // Debounce search query
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Search query
  const { data: searchResults, isLoading: isSearching } = useQuery<{
    packages: NpmPackage[];
  }>({
    queryKey: ["npm-search", debouncedQuery],
    queryFn: async () => {
      if (!debouncedQuery) return { packages: [] };
      const packages = await searchNpmPackages(debouncedQuery);
      return { packages };
    },
    enabled: debouncedQuery.length > 0,
    staleTime: 5 * 60 * 1000,
  });

  const installedPackages = useMemo(() => getInstalledPackages(templateData), [templateData]);

  const isInstalled = useCallback(
    (packageName: string) => installedPackages.some((p) => p.name === packageName),
    [installedPackages]
  );

  // Copy the root package.json from the WebContainer into the project,
  // persist it, and return the updated project
  const syncPackageJson = async (): Promise<TemplateFolder | null> => {
    // The explorer store holds the most recent project state
    const explorer = useFileExplorer.getState();
    const currentData = explorer.templateData ?? templateData;
    if (!webContainerInstance || !currentData) {
      return null;
    }

    try {
      const packageJsonContent = await webContainerInstance.fs.readFile(
        "/package.json",
        "utf-8"
      );

      const updatedTemplateData = JSON.parse(
        JSON.stringify(currentData)
      ) as TemplateFolder;
      // Only the root package.json; nested ones (e.g. in a monorepo) are untouched
      const packageJson = findFileByPath(updatedTemplateData, "package.json");
      if (!packageJson) {
        return null;
      }
      packageJson.content = packageJsonContent;

      if (saveTemplateData) {
        await saveTemplateData(updatedTemplateData);
      }

      // Refresh an open package.json tab so saving it later doesn't undo the
      // install. Leave it alone if the user has unsaved edits in it.
      explorer.setOpenFiles(
        useFileExplorer.getState().openFiles.map((f) =>
          f.id === "package.json" && !f.hasUnsavedChanges
            ? { ...f, content: packageJsonContent, originalContent: packageJsonContent }
            : f
        )
      );

      return updatedTemplateData;
    } catch (error) {
      console.error("Failed to sync package.json:", error);
      toast.error("Package changed, but package.json could not be saved");
      return null;
    }
  };

  const installPackage = async (packageName: string, isDev = false) => {
    if (!webContainerInstance) {
      toast.error("WebContainer not ready. Please wait and try again.");
      return;
    }

    setInstallingPackage(packageName);

    try {
      const args = ["install", packageName];
      if (isDev) args.push("--save-dev");

      const process = await webContainerInstance.spawn("npm", args);

      // Wait for the process to finish
      const exitCode = await process.exit;

      if (exitCode === 0) {
        const updatedData = await syncPackageJson();
        toast.success(`Installed ${packageName}`);
        if (updatedData) {
          onPackageInstalled?.(updatedData);
        }
      } else {
        toast.error(`Failed to install ${packageName}`);
      }
    } catch (error) {
      console.error("Install error:", error);
      toast.error(`Failed to install ${packageName}`);
    } finally {
      setInstallingPackage(null);
    }
  };

  const uninstallPackage = async (packageName: string) => {
    if (!webContainerInstance) {
      toast.error("WebContainer not ready");
      return;
    }

    setInstallingPackage(packageName);

    try {
      const process = await webContainerInstance.spawn("npm", [
        "uninstall",
        packageName,
      ]);
      const exitCode = await process.exit;

      if (exitCode === 0) {
        const updatedData = await syncPackageJson();
        toast.success(`Uninstalled ${packageName}`);
        if (updatedData) {
          onPackageInstalled?.(updatedData);
        }
      } else {
        toast.error(`Failed to uninstall ${packageName}`);
      }
    } catch (error) {
      console.error("Uninstall error:", error);
      toast.error(`Failed to uninstall ${packageName}`);
    } finally {
      setInstallingPackage(null);
    }
  };

  return {
    searchQuery,
    setSearchQuery,
    debouncedQuery,
    setDebouncedQuery,
    searchResults,
    isSearching,
    installedPackages,
    installingPackage,
    installPackage,
    uninstallPackage,
    isInstalled,
  };
}
