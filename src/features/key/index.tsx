import { KeyHeader } from "./components/header";
import { KeyTable } from "./components/table";
import { KeyContextProvider } from "./context";
import { CreateKeyModal } from "./modals/create-key";
import { CreatedKeyModal } from "./modals/created-key";
import { RevokeKeyModal } from "./modals/revoke-key";

export const KeysPageContent = (): React.ReactNode => {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <KeyHeader />
      <KeyTable />
      <CreateKeyModal />
      <CreatedKeyModal />
      <RevokeKeyModal />
    </div>
  );
};

export const KeysPage = (): React.ReactNode => {
  return (
    <KeyContextProvider>
      <KeysPageContent />
    </KeyContextProvider>
  );
};
