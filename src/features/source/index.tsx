import { SourceFilter } from "./components/filter";
import { SourceHeader } from "./components/header";
import { SourceTable } from "./components/table";
import { SourceContextProvider } from "./context";
import { AddSourceModal } from "./modals/add-source";
import { DeleteConfirmModal } from "./modals/delete-confirm";

export const SourcesPageContent = (): React.ReactNode => {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <SourceHeader />
      <SourceFilter />
      <SourceTable />
      <AddSourceModal />
      <DeleteConfirmModal />
    </div>
  );
};

export const SourcesPage = (): React.ReactNode => {
  return (
    <SourceContextProvider>
      <SourcesPageContent />
    </SourceContextProvider>
  );
};
