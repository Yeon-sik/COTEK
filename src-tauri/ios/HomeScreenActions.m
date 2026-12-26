#import <UIKit/UIKit.h>
#import <objc/runtime.h>
#import "PersonalOSEntries.h"

static BOOL openShortcut(UIApplicationShortcutItem *item) {
    if ([item.type isEqualToString:@"com.yeonsik.note.quick-capture"]) {
        personal_os_open_quick_capture();
    } else if ([item.type isEqualToString:@"com.yeonsik.note.today-records"]) {
        personal_os_open_today_records();
    } else {
        return NO;
    }
    return YES;
}

// Tauri owns both delegates. Attach only the quick-action callbacks and preserve its scene setup.
@interface PersonalOSHomeActions : NSObject
@end

@implementation PersonalOSHomeActions

- (void)application:(UIApplication *)app performActionForShortcutItem:(UIApplicationShortcutItem *)item
  completionHandler:(void (^)(BOOL))completed {
    completed(openShortcut(item));
}

- (void)windowScene:(UIWindowScene *)scene performActionForShortcutItem:(UIApplicationShortcutItem *)item
  completionHandler:(void (^)(BOOL))completed {
    completed(openShortcut(item));
}

static void addShortcutCallback(Class delegateClass, SEL selector) {
    if (!delegateClass) return;
    Method callback = class_getInstanceMethod(PersonalOSHomeActions.class, selector);
    class_addMethod(delegateClass, selector, method_getImplementation(callback), method_getTypeEncoding(callback));
}

+ (void)load {
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(didLaunch:)
                                               name:UIApplicationDidFinishLaunchingNotification object:nil];
}

// UIKit asks the app delegate for a configuration only when it creates a scene
// session. Later launches restore the saved session, so attach to the scene
// delegate itself. Tao registers that class before the app starts, and no scene
// connects until launching has finished.
+ (void)didLaunch:(NSNotification *)notification {
    UIApplication *app = notification.object;
    openShortcut(notification.userInfo[UIApplicationLaunchOptionsShortcutItemKey]);
    addShortcutCallback(object_getClass(app.delegate), @selector(application:performActionForShortcutItem:completionHandler:));

    Class sceneDelegate = NSClassFromString(@"TaoSceneDelegate");
    addShortcutCallback(sceneDelegate, @selector(windowScene:performActionForShortcutItem:completionHandler:));

    // A shortcut that starts the app arrives with the scene connection instead.
    SEL selector = @selector(scene:willConnectToSession:options:);
    Method method = class_getInstanceMethod(sceneDelegate, selector);
    if (!method) return;
    typedef void (*ConnectScene)(id, SEL, UIScene *, UISceneSession *, UISceneConnectionOptions *);
    ConnectScene original = (ConnectScene)method_getImplementation(method);
    IMP observing = imp_implementationWithBlock(^(id receiver, UIScene *scene, UISceneSession *session,
                                                  UISceneConnectionOptions *options) {
        original(receiver, selector, scene, session, options);
        openShortcut(options.shortcutItem);
    });
    class_replaceMethod(sceneDelegate, selector, observing, method_getTypeEncoding(method));
}
@end
