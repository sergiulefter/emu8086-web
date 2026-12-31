/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
/**
 * Example programs bundled with emu8086-web (original code written for this
 * project, plus the two classroom programs from the course).
 * Every example is assembled and executed by tests/integration/examples.test.ts.
 */
export interface Example {
  name: string;
  fileName: string;
  /** Keys to type when the example waits for input (used by tests). */
  input?: string;
  /** Expected text on the emulator screen after a normal run (tests). */
  expectScreen?: string;
  /** Runs until the user stops it. */
  endless?: true;
  source: string;
}

export const EXAMPLES: Example[] = [
  {
    name: 'Hello, world',
    fileName: 'hello.asm',
    expectScreen: 'Hello, world!',
    source: `; Hello, world: prints a message with DOS function 09h.
org 100h

    mov dx, offset msg  ; DS:DX -> '$'-terminated string
    mov ah, 09h
    int 21h

    ret                 ; return to the operating system

msg db 'Hello, world!', 0Dh, 0Ah, '$'
`,
  },
  {
    name: 'add / subtract',
    fileName: 'add_sub.asm',
    expectScreen: '25 + 17 = 42\n25 - 17 = 8',
    source: `; add / subtract: computes 25 + 17 and 25 - 17 and prints both results.
org 100h

    mov dx, offset msg_add
    mov ah, 9
    int 21h
    mov al, 25
    add al, 17          ; AL = 42
    call print_num

    mov dx, offset msg_sub
    mov ah, 9
    int 21h
    mov al, 25
    sub al, 17          ; AL = 8
    call print_num

    mov ax, 4C00h       ; terminate with exit code 0
    int 21h

msg_add db '25 + 17 = $'
msg_sub db 0Dh, 0Ah, '25 - 17 = $'

; prints AL (0..255) as an unsigned decimal number
print_num proc
    mov ah, 0
    mov bl, 10
    mov cx, 0
next_digit:
    div bl              ; AL = AX / 10, AH = remainder
    push ax             ; keep the remainder (AH)
    inc cx
    mov ah, 0
    cmp al, 0
    jne next_digit
print_digit:
    pop dx
    mov dl, dh          ; remainder -> DL
    add dl, '0'
    mov ah, 2
    int 21h
    loop print_digit
    ret
print_num endp
`,
  },
  {
    name: 'calculate sum',
    fileName: 'sum.asm',
    expectScreen: 'sum = 276',
    source: `; calculate sum: adds the bytes of an array and prints the total.
org 100h

    mov si, offset numbers
    mov cx, count
    mov ax, 0
sum_loop:
    add al, [si]        ; add the next element
    adc ah, 0           ; carry into the high byte
    inc si
    loop sum_loop
    mov total, ax

    mov dx, offset msg
    mov ah, 9
    int 21h
    mov ax, total
    call print_word
    ret

numbers db 12, 7, 33, 120, 5, 99
count   equ $ - numbers
total   dw ?
msg     db 'sum = $'

; prints AX as an unsigned decimal number
print_word proc
    mov bx, 10
    mov cx, 0
pw_next:
    mov dx, 0
    div bx              ; AX = DX:AX / 10, DX = remainder
    push dx
    inc cx
    cmp ax, 0
    jne pw_next
pw_print:
    pop dx
    add dl, '0'
    mov ah, 2
    int 21h
    loop pw_print
    ret
print_word endp
`,
  },
  {
    name: 'compare numbers',
    fileName: 'compare.asm',
    input: '73',
    expectScreen: 'first digit: 7\nsecond digit: 3\nthe first one is larger.',
    source: `; compare numbers: reads two digits and reports which one is larger.
org 100h

    mov dx, offset ask1
    mov ah, 9
    int 21h
    mov ah, 1           ; read a character (with echo) -> AL
    int 21h
    mov bl, al

    mov dx, offset ask2
    mov ah, 9
    int 21h
    mov ah, 1
    int 21h
    mov bh, al

    cmp bl, bh
    ja first_bigger
    jb second_bigger
    mov dx, offset same
    jmp show
first_bigger:
    mov dx, offset big1
    jmp show
second_bigger:
    mov dx, offset big2
show:
    mov ah, 9
    int 21h
    ret

ask1 db 'first digit: $'
ask2 db 0Dh, 0Ah, 'second digit: $'
big1 db 0Dh, 0Ah, 'the first one is larger.$'
big2 db 0Dh, 0Ah, 'the second one is larger.$'
same db 0Dh, 0Ah, 'they are equal.$'
`,
  },
  {
    name: 'binary, hex and octal values',
    fileName: 'bases.asm',
    expectScreen: '10110101b',
    source: `; binary, hex and octal values: one number written in different bases.
org 100h

    mov al, 10110101b   ; binary
    mov bl, 0B5h        ; hexadecimal (starts with a digit!)
    mov cl, 265o        ; octal
    mov dl, 181         ; decimal
    ; AL, BL, CL and DL now hold the same value.

    ; print BL in binary, most significant bit first
    mov cx, 8
print_bit:
    mov dl, '0'
    shl bl, 1           ; next bit -> CF
    adc dl, 0           ; DL = '0' + CF
    mov ah, 2
    int 21h
    loop print_bit
    mov dl, 'b'
    int 21h
    ret
`,
  },
  {
    name: 'palindrome',
    fileName: 'palindrome.asm',
    expectScreen: "'level' is a palindrome.",
    source: `; palindrome: checks whether a string reads the same backwards.
org 100h

    mov si, offset text             ; first character
    mov di, offset text + len - 1   ; last character
    mov cx, len / 2
check:
    mov al, [si]
    cmp al, [di]
    jne not_palindrome
    inc si
    dec di
    loop check
    mov dx, offset yes
    jmp print
not_palindrome:
    mov dx, offset no
print:
    mov ah, 9
    int 21h
    ret

text db 'level'
len  equ $ - text
yes  db "'level' is a palindrome.$"
no   db "'level' is not a palindrome.$"
`,
  },
  {
    name: 'simple i/o',
    fileName: 'simple_io.asm',
    input: 'Hi 8086\r',
    expectScreen: 'HI 8086',
    source: `; simple i/o: type on the emulator screen; letters are echoed in
; upper case. Press Enter to finish.
org 100h

next_key:
    mov ah, 0           ; BIOS: wait for a key -> AL = ASCII code
    int 16h
    cmp al, 13          ; Enter?
    je done
    cmp al, 'a'
    jb show
    cmp al, 'z'
    ja show
    sub al, 20h         ; lower case -> upper case
show:
    mov ah, 0Eh         ; BIOS teletype output
    int 10h
    jmp next_key
done:
    ret
`,
  },
  {
    name: 'video memory: H (B800h)',
    fileName: 'vga_h.asm',
    expectScreen: 'H',
    source: `org 100h

MOV AX, 0B800h
MOV DS, AX

; MOV CL, 041h
MOV CL, 'H'
MOV CH, 0000_1111b
MOV BX, 0
MOV [BX], CX

RET
`,
  },
  {
    name: 'video memory: diagonal HELLO',
    fileName: 'vga_hello.asm',
    expectScreen: 'H\n E\n  L\n   L\n    O',
    source: `ORG 100h
MOV AX, 0B800h
MOV DS, AX
MOV CH,15

MOV CL, 'H'
MOV BX, 0
MOV [BX], CX

MOV CL, 'E'
ADD BX, 162             ; one row (160 bytes) down + one column (2 bytes) right
MOV [BX], CX

MOV CL, 'L'
ADD BX, 162
MOV [BX], CX

MOV CL, 'L'
ADD BX, 162
MOV [BX], CX

MOV CL, 'O'
ADD BX, 162
MOV [BX], CX

RET                     ; returns to operating system.
`,
  },
  {
    name: 'video memory: colours',
    fileName: 'vga_colors.asm',
    expectScreen: 'ABCDEFGHIJKLMNOP',
    source: `; text attributes: 16 cells, white text on each of the 16 background colours.
; attribute byte = background (high nibble) * 16 + foreground (low nibble)
org 100h

    mov ax, 0B800h
    mov es, ax
    mov di, 0           ; top-left cell
    mov al, 'A'         ; character
    mov ah, 0Fh         ; attribute: white on black
    mov cx, 16
next_color:
    mov es:[di], ax     ; character byte, then attribute byte
    add di, 2           ; next cell
    inc al
    add ah, 10h         ; next background colour
    loop next_color
    ret
`,
  },
  {
    name: 'graphics: pixels (mode 13h)',
    fileName: 'pixels.asm',
    input: ' ',
    source: `; graphics: draws a box and its diagonal, one pixel at a time, with BIOS function 0Ch.
; video mode 13h is 320 pixels wide and 200 high, with 256 colours.
org 100h

    mov ah, 00h         ; set video mode
    mov al, 13h         ; 320x200, 256 colours
    int 10h

    mov ah, 0Ch         ; put pixel: AL = colour, CX = column, DX = row
    mov al, 14          ; yellow
    mov cx, 110
top_and_bottom:
    mov dx, 50          ; top edge
    int 10h
    mov dx, 150         ; bottom edge
    int 10h
    inc cx
    cmp cx, 210
    jbe top_and_bottom

    mov al, 10          ; light green
    mov dx, 50
left_and_right:
    mov cx, 110         ; left edge
    int 10h
    mov cx, 210         ; right edge
    int 10h
    inc dx
    cmp dx, 150
    jbe left_and_right

    mov al, 12          ; light red
    mov cx, 110
    mov dx, 50
diagonal:
    int 10h
    inc cx              ; one pixel right
    inc dx              ; one pixel down
    cmp cx, 210
    jbe diagonal

    mov ah, 00h         ; wait for a key
    int 16h

    mov ah, 00h         ; back to the 80x25 text mode
    mov al, 03h
    int 10h
    ret
`,
  },
  {
    name: 'graphics: 256 colours (A000h)',
    fileName: 'colours256.asm',
    input: ' ',
    source: `; graphics: shows all 256 colours by writing to video memory.
; in video mode 13h every pixel is one byte at A000h; the pixel in column x
; of row y is at offset y * 320 + x, and the byte is its colour number.
org 100h

    mov ax, 0013h       ; AH = 00h set video mode, AL = 13h
    int 10h

    mov ax, 0A000h
    mov es, ax
    mov di, 0           ; ES:DI -> the top-left pixel
    cld

    mov bl, 0           ; colour of the first square in this row of squares
    mov dh, 16          ; 16 rows of squares
next_squares:
    mov dl, 12          ; each square is 12 pixels high
next_line:
    mov al, bl
    mov bh, 16          ; 16 squares across
next_square:
    mov ah, al          ; AX = two pixels of the same colour
    mov cx, 10          ; 10 words = 20 pixels wide
    rep stosw
    inc al              ; next colour
    dec bh
    jnz next_square
    dec dl
    jnz next_line
    add bl, 16
    dec dh
    jnz next_squares

    mov ah, 00h         ; wait for a key
    int 16h

    mov ax, 0003h       ; back to the 80x25 text mode
    int 10h
    ret
`,
  },
  {
    name: 'graphics: text and mouse',
    fileName: 'mouse.asm',
    input: ' ',
    source: `; graphics: hold the left mouse button and move over the screen to draw.
; characters printed in video mode 13h become part of the picture (40x25 characters of 8x8 pixels).
org 100h

    mov ax, 0013h       ; AH = 00h set video mode, AL = 13h
    int 10h

    mov dx, offset help ; print the instructions
    mov ah, 09h
    int 21h

    mov ax, 0           ; reset the mouse
    int 33h
    cmp ax, 0           ; no mouse?
    je exit

next:
    mov ah, 01h         ; has a key been pressed?
    int 16h
    jnz key

    mov ax, 3           ; read the mouse: BX = buttons, CX = column * 2, DX = row
    int 33h
    test bx, 1          ; is the left button down?
    jz next
    shr cx, 1           ; columns are counted 0 to 639, the picture has 320
    mov ah, 0Ch         ; put pixel
    mov al, 14          ; yellow
    int 10h
    jmp next

key:
    mov ah, 00h         ; take the key out of the buffer
    int 16h
exit:
    mov ax, 0003h       ; back to the 80x25 text mode
    int 10h
    ret

help db 'left button draws, any key exits$'
`,
  },
  {
    name: 'EXE program: segments',
    fileName: 'exe_segments.asm',
    expectScreen: 'sum: 50\nstack segment is used: yes',
    source: `; An EXE program has several segments of up to 64 KB each.
; The loader puts the program anywhere in memory, so the
; addresses of the segments are known only when it starts.

data segment
    numbers dw 12, 7, 30, 1
    count   equ ($ - numbers) / 2
    text1   db "sum: $"
    text2   db 13, 10, "stack segment is used: $"
    yes     db "yes$"
data ends

stack segment stack
    dw 64 dup(0)
stack ends

code segment
start:
    mov ax, data        ; DS does not point to the data yet
    mov ds, ax

    lea dx, text1
    call print
    lea si, numbers
    mov cx, count
    mov ax, 0
next:
    add ax, [si]
    add si, 2
    loop next
    call print_number

    lea dx, text2
    call print
    mov ax, ss
    cmp ax, stack       ; SS was set from the EXE header
    jne done
    lea dx, yes
    call print
done:
    mov ax, 4c00h
    int 21h

; prints the text at DS:DX
print proc
    push ax
    mov ah, 9
    int 21h
    pop ax
    ret
print endp

; prints AX as a decimal number
print_number proc
    mov bx, 10
    mov cx, 0
divide:
    mov dx, 0
    div bx
    push dx             ; the last digit comes first
    inc cx
    cmp ax, 0
    jne divide
digit:
    pop dx
    add dl, '0'
    mov ah, 2
    int 21h
    loop digit
    ret
print_number endp
code ends

end start
`,
  },
  {
    name: 'EXE program: .model small',
    fileName: 'exe_model.asm',
    expectScreen: 'EXE program',
    source: `; The short way to write segments: .stack, .data and .code.

.model small
.stack 100h

.data
    text    db "EXE program", 0
    colour  db 1

.code
start:
    mov ax, @data
    mov ds, ax
    mov ax, 0b800h      ; ES points to the video memory
    mov es, ax

    mov di, 0
    lea si, text
next:
    mov al, [si]
    cmp al, 0
    je done
    mov ah, colour
    mov es:[di], ax     ; a character and its colour
    inc colour
    inc si
    add di, 2
    jmp next
done:
.exit

end start
`,
  },
  {
    name: 'virtual device: LED display',
    fileName: 'led.asm',
    source: `; virtual device: the LED display shows the signed number in port 199 (one word).
; the next line opens it. it is also in the "virtual devices" menu of the emulator.
#start=led_display.exe#

org 100h

    mov ax, 10          ; count down from 10 to -10
next:
    out 199, ax         ; show AX

    push ax
    mov cx, 7           ; wait half a second:
    mov dx, 0A120h      ; CX:DX = 0007A120h = 500000 microseconds
    mov ah, 86h
    int 15h
    pop ax

    dec ax
    cmp ax, -10
    jge next

    ret
`,
  },
  {
    name: 'virtual device: traffic lights',
    fileName: 'traffic.asm',
    endless: true,
    source: `; virtual device: a crossing with four traffic lights, controlled by port 4 (one word).
; each road has three bits: green, yellow, red. a car waits unless its light is green.
#start=traffic_lights.exe#

org 100h

start:
    mov si, offset plan
next:
    mov ax, [si]        ; switch the lights
    out 4, ax

    mov cx, [si+2]      ; wait CX:DX microseconds
    mov dx, [si+4]
    mov ah, 86h
    int 15h

    add si, 6           ; next row of the plan
    cmp si, offset plan_end
    jb next
    jmp start           ; runs until you press stop

; how long to keep the lights:
;   4 seconds = 4000000 = 003D0900h
;   1 second  = 1000000 = 000F4240h

;    left, top, right, bottom: 3 bits each
plan dw 001001001001b, 000Fh, 4240h     ; all red
     dw 010001010001b, 000Fh, 4240h     ; left and right: yellow
     dw 100001100001b, 003Dh, 0900h     ;                 green
     dw 010001010001b, 000Fh, 4240h     ;                 yellow
     dw 001001001001b, 000Fh, 4240h     ; all red
     dw 001010001010b, 000Fh, 4240h     ; top and bottom: yellow
     dw 001100001100b, 003Dh, 0900h     ;                 green
     dw 001010001010b, 000Fh, 4240h     ;                 yellow
plan_end:
`,
  },
  {
    name: 'virtual device: Simple.exe',
    fileName: 'simple.asm',
    endless: true,
    source: `; virtual device: boxes for typing numbers into ports 110 (one byte) and 112 (one word).
; type a number from 0 to 255 in the first box: the last box shows its square.
#start=simple.exe#

org 100h

next:
    in al, 110          ; the number that was typed
    mul al              ; AX = AL * AL
    out 112, ax         ; show the square

    mov cx, 0           ; wait 50000 microseconds = 0000C350h
    mov dx, 0C350h
    mov ah, 86h
    int 15h

    jmp next            ; runs until you press stop
`,
  },
  {
    name: 'virtual device: printer',
    fileName: 'printer.asm',
    source: `; virtual device: a printer that prints the characters written to port 130.
#start=printer.exe#

org 100h

    mov si, offset text
next:
    mov al, [si]        ; next character
    cmp al, 0
    je done
    out 130, al         ; print it
busy:
    in al, 130          ; the printer sets the port to 0
    cmp al, 0           ; when it is ready for more
    jne busy

    inc si
    jmp next
done:
    ret

; 10 = new line, 12 = new page, 7 = beep
text db 12, 'SHOPPING LIST', 10
     db '-------------', 10
     db '2  bread', 10
     db '6  eggs', 10
     db '1  milk', 10, 7, 0
`,
  },
  {
    name: 'virtual device: VGA state',
    fileName: 'vga_state.asm',
    expectScreen: '123',
    source: `; virtual device: VGA_STATE sets port 3DAh to 0 and 255 in turn, one second each.
; on a real PC, bit 3 of this port is 1 while the monitor goes back to the top of the
; screen (vertical retrace). games wait for it, so that their pictures do not flicker.
#start=vga_state.exe#

org 100h

    mov bl, '1'
next:
    mov dx, 3DAh
wait0:
    in al, dx           ; wait until bit 3 is 0
    test al, 8
    jnz wait0
wait1:
    in al, dx           ; wait until it becomes 1
    test al, 8
    jz wait1

    mov dl, bl          ; print the number of the retrace
    mov ah, 2
    int 21h

    inc bl
    cmp bl, '3'
    jbe next

    ret
`,
  },
  {
    name: 'virtual device: thermometer',
    fileName: 'thermometer.asm',
    endless: true,
    source: `; virtual device: a thermometer (port 125) above a heater (bit 0 of port 127).
; this program keeps the temperature between 30 and 40 degrees.
#start=thermometer.exe#

org 100h

check:
    mov cx, 0           ; wait 50000 microseconds = 0000C350h
    mov dx, 0C350h
    mov ah, 86h
    int 15h

    in al, 125          ; temperature, a signed byte
    cmp al, 40
    jge warm
    cmp al, 30
    jg check            ; between: leave the heater as it is

    mov al, 1           ; 30 or colder: heater on
    out 127, al
    jmp check
warm:
    mov al, 0           ; 40 or warmer: heater off
    out 127, al
    jmp check           ; runs until you press stop
`,
  },
  {
    name: 'virtual device: stepper motor',
    fileName: 'stepper.asm',
    source: `; virtual device: a stepper motor on port 7. bits 0, 1 and 2 turn on three magnets
; that pull the nearest tooth of the rotor. the motor sets bit 7 when it has moved.
; this program makes one turn to the right and one to the left.
#start=stepper_motor.exe#

org 100h

    mov cx, 8           ; 8 teeth x 4 steps = one turn
to_right:
    mov si, offset right
    call four_steps
    loop to_right

    mov cx, 8
to_left:
    mov si, offset left
    call four_steps
    loop to_left

    ret

four_steps:             ; does the four steps at SI
    mov bl, 4
busy:
    in al, 7            ; wait until the motor is ready
    test al, 10000000b
    jz busy

    mov al, [si]        ; next magnets
    out 7, al
    inc si
    dec bl
    jnz busy
    ret

;        magnets 210  a tooth is pulled between two magnets
right db 00000110b  ; when both are on
      db 00000100b
      db 00000011b
      db 00000010b

left  db 00000011b
      db 00000001b
      db 00000110b
      db 00000010b
`,
  },
  {
    name: 'virtual device: robot',
    fileName: 'robot.asm',
    input: 'q',
    expectScreen: 'press any key to stop the robot',
    source: `; virtual device: a robot that takes commands from port 9, reports what it sees in
; port 10 and its status in port 11.
; this robot wanders about and switches on every lamp it finds.
; click on the robot, the wall or the lamp below the map, then on the map to change it.
#start=robot.exe#

org 100h

forward  equ 1          ; the commands
left     equ 2
right    equ 3
examine  equ 4
lamp_on  equ 5

    mov dx, offset help
    mov ah, 9
    int 21h

look:
    mov ah, 1           ; stop when a key is pressed
    int 16h
    jnz stop

    mov al, examine     ; what is in front of the robot?
    call robot
    in al, 10
    cmp al, 8           ; 8: a lamp that is off
    je lamp
    cmp al, 0           ; 0: nothing. 7: a lamp that is on, 255: a wall
    jne turn

    mov al, forward
    call robot
    call ticks
    test dl, 111b       ; turns now and then on a free way too
    jnz look
    jmp turn

lamp:
    mov al, lamp_on
    call robot
turn:
    call ticks          ; the clock chooses the side
    mov al, left
    test dl, 1000b
    jz side
    mov al, right
side:
    call robot
    jmp look

stop:
    mov ah, 0           ; take the key
    int 16h
    ret

robot:                  ; gives the command in AL and waits until it is done
    mov ah, al
    mov al, 10b         ; bit 1 of the status means busy. it is set here first
    out 11, al          ; because the robot may need a moment to see the command
    mov al, ah
    out 9, al
busy:
    in al, 11
    test al, 10b        ; the robot clears it
    jnz busy
    ret

ticks:                  ; DX = clock ticks, 18.2 in a second
    push ax
    mov ah, 0
    int 1Ah
    pop ax
    ret

help db 'press any key to stop the robot$'
`,
  },
];

export const TEMPLATES = {
  com: `; You may customize this and other start-up templates;
; this is the emu8086-web COM template.

org 100h

; add your code here

ret
`,
  exe: `; You may customize this and other start-up templates;
; this is the emu8086-web EXE template.

data segment
    ; add your data here
    message db "press any key...$"
data ends

stack segment stack
    dw 128 dup(0)
stack ends

code segment
start:
    mov ax, data        ; DS and ES do not point to your data at the start
    mov ds, ax
    mov es, ax

    ; add your code here

    lea dx, message
    mov ah, 9
    int 21h             ; print the message

    mov ah, 1
    int 21h             ; wait for a key

    mov ax, 4c00h       ; exit to DOS
    int 21h
code ends

end start               ; the first instruction of the program
`,
  bin: `#make_bin#

#LOAD_SEGMENT=0500h#
#LOAD_OFFSET=0000h#

; set entry point:
#CS=0500h#
#IP=0000h#

; set segment registers
#DS=0500h#
#ES=0500h#

; set stack
#SS=0500h#
#SP=FFFEh#

; add your code here

HLT           ; halt!
`,
  boot: `; a boot record is loaded by the BIOS at 0000:7C00.
; emu8086-web loads it there directly (no virtual floppy).

#make_boot#
org 7c00h

; add your code here

hlt
`,
  empty: '',
};
