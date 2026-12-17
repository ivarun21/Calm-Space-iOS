// Calm toast: soft lavender card, deep violet text, a whisper of sun
// yellow on success. Our own design, never a system message.
import { BaseToast, ErrorToast, ToastConfigParams } from "react-native-toast-message";

const card = {
  width: "92%" as const,
  maxWidth: 560,
  alignSelf: "center" as const,
  backgroundColor: "#FFFFFF",
  borderRadius: 20,
  borderLeftWidth: 6,
  shadowColor: "#C3A6E8",
  shadowOpacity: 0.4,
  shadowRadius: 14,
  elevation: 8,
};

const toastConfig = {
  success: (props: ToastConfigParams<any>) => (
    <BaseToast
      {...props}
      style={{ ...card, borderLeftColor: "#F6D67C" }}
      contentContainerStyle={{ paddingHorizontal: 16, justifyContent: "center" }}
      text1Style={{ fontSize: 16, textAlign: "center", fontWeight: "700", color: "#35215E" }}
      text2Style={{ textAlign: "center", color: "#5F4B8B" }}
      text1NumberOfLines={2}
      text2NumberOfLines={3}
    />
  ),
  error: (props: ToastConfigParams<any>) => (
    <ErrorToast
      {...props}
      style={{ ...card, borderLeftColor: "#8A72D6" }}
      contentContainerStyle={{ paddingHorizontal: 16, justifyContent: "center" }}
      text1Style={{ fontSize: 16, textAlign: "center", fontWeight: "700", color: "#35215E" }}
      text2Style={{ textAlign: "center", color: "#5F4B8B" }}
      text1NumberOfLines={2}
      text2NumberOfLines={3}
    />
  ),
  info: (props: ToastConfigParams<any>) => (
    <BaseToast
      {...props}
      style={{ ...card, borderLeftColor: "#A589E8" }}
      contentContainerStyle={{ paddingHorizontal: 16, justifyContent: "center" }}
      text1Style={{ fontSize: 16, textAlign: "center", fontWeight: "700", color: "#35215E" }}
      text2Style={{ textAlign: "center", color: "#5F4B8B" }}
      text1NumberOfLines={2}
      text2NumberOfLines={3}
    />
  ),
};

export default toastConfig;
